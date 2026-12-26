import type { EnvironmentId, MotionPersonalTemplateVersion } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useFilesystemReadAccess } from "../../state/filesystem";
import { useAtomCommand } from "../../state/use-atom-command";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

const empty: readonly MotionPersonalTemplateVersion[] = [];

export function useMotionPersonalTemplates(environmentId: EnvironmentId | null, active = true) {
  const gt = useGT();
  const messages = useMessages();
  const access = useFilesystemReadAccess(environmentId, messages);
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const [refreshCount, setRefreshCount] = useState(0);
  const [result, setResult] = useState<{
    readonly environmentId: EnvironmentId;
    readonly refreshCount: number;
    readonly versions: readonly MotionPersonalTemplateVersion[];
    readonly error: string | null;
  } | null>(null);

  const load = useStableCallback(
    async (id: EnvironmentId, attempt: number, signal: AbortSignal) => {
      const reply = await run(
        { environmentId: id, input: { cwd: ".", action: { type: "personalTemplates" } } },
        { signal },
      );
      if (signal.aborted) return;
      if (reply._tag === "Success" && reply.value.type === "personalTemplates") {
        setResult({
          environmentId: id,
          refreshCount: attempt,
          versions: reply.value.versions,
          error: null,
        });
      } else {
        const error =
          reply._tag === "Failure"
            ? thrownErrorMessage(squashAtomCommandFailure(reply), messages)
            : null;
        setResult({
          environmentId: id,
          refreshCount: attempt,
          versions: empty,
          error: error ?? gt("Unable to load personal templates."),
        });
      }
    },
  );

  const canLoad = active && access.canReadFiles;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load template versions from the selected host.
  useEffect(() => {
    if (environmentId === null || !canLoad) return;
    const controller = new AbortController();
    void load(environmentId, refreshCount, controller.signal);
    return () => controller.abort();
  }, [environmentId, canLoad, refreshCount, load]);

  const current = result?.environmentId === environmentId ? result : null;
  return {
    versions: canLoad ? (current?.versions ?? empty) : empty,
    error: access.error ?? (canLoad ? current?.error : null),
    pending: active && (access.isPending || (canLoad && current?.refreshCount !== refreshCount)),
    refresh: () => setRefreshCount((current) => current + 1),
    setDefault: async (ref: MotionPersonalTemplateVersion["ref"]) => {
      if (!environmentId) return false;
      const reply = await run({
        environmentId,
        input: { cwd: ".", action: { type: "setPersonalTemplateDefault", ref } },
      });
      if (reply._tag !== "Success" || reply.value.type !== "personalTemplates") return false;
      setResult({ environmentId, refreshCount, versions: reply.value.versions, error: null });
      return true;
    },
  };
}

export function latestMotionPersonalTemplates(versions: readonly MotionPersonalTemplateVersion[]) {
  const latest = new Map<string, MotionPersonalTemplateVersion>();
  for (const version of versions) {
    const current = latest.get(version.ref.id);
    if (
      version.isDefault ||
      (!current?.isDefault && (current?.ref.version ?? 0) < version.ref.version)
    )
      latest.set(version.ref.id, version);
  }
  return [...latest.values()];
}
