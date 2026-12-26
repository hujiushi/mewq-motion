import type {
  MotionAudioAnalysis,
  MotionAudioClip,
  MotionVideoTarget,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useAtomCommand } from "../../state/use-atom-command";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

export function useMotionAudioAnalysis(
  thread: ScopedThreadRef,
  cwd: string,
  target: MotionVideoTarget | undefined,
  enabled: boolean,
  clips: readonly MotionAudioClip[],
) {
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const [analysis, setAnalysis] = useState<ReadonlyMap<string, MotionAudioAnalysis>>(
    () => new Map(),
  );
  const resolved = useRef(new Set<string>());
  const paths = JSON.stringify(enabled ? [...new Set(clips.map(({ path }) => path))].sort() : []);
  const load = useStableCallback(async (paths: readonly string[], signal: AbortSignal) => {
    for (const path of paths) {
      if (signal.aborted) return;
      if (resolved.current.has(path)) continue;
      const result = await run(
        {
          environmentId: thread.environmentId,
          input: {
            cwd,
            threadId: thread.threadId,
            ...target,
            action: { type: "audioAnalysis", path },
          },
        },
        { signal },
      );
      if (signal.aborted) return;
      resolved.current.add(path);
      if (result._tag === "Success" && result.value.type === "audioAnalysis") {
        const value = result.value;
        setAnalysis((before) => new Map(before).set(path, value));
      }
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches signal data for the mounted workbench's current media.
  useEffect(() => {
    const controller = new AbortController();
    void load(JSON.parse(paths) as string[], controller.signal);
    return () => controller.abort();
  }, [paths, load]);
  return analysis;
}
