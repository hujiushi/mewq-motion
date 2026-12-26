import type {
  EnvironmentId,
  MotionEntitlementState,
  MotionInstalledStyleKitSummary,
} from "@t3tools/contracts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { useFilesystemReadAccess } from "../../state/filesystem";
import { useAtomCommand } from "../../state/use-atom-command";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

const emptyKits: readonly MotionInstalledStyleKitSummary[] = [];
const defaultEntitlement: MotionEntitlementState = {
  tier: "free",
  licensedKitIds: [],
  source: "default",
};

export function useMotionStyleKits(environmentId: EnvironmentId | null, active = true) {
  const gt = useGT();
  const messages = useMessages();
  const access = useFilesystemReadAccess(environmentId, messages);
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const [refreshCount, setRefreshCount] = useState(0);
  const [state, setState] = useState<{
    readonly environmentId: EnvironmentId;
    readonly refreshCount: number;
    readonly kits: readonly MotionInstalledStyleKitSummary[];
    readonly entitlement: MotionEntitlementState;
    readonly error: string | null;
  } | null>(null);

  const load = useStableCallback(
    async (id: EnvironmentId, attempt: number, signal: AbortSignal) => {
      const reply = await run(
        { environmentId: id, input: { cwd: ".", action: { type: "styleKits" } } },
        { signal },
      );
      if (signal.aborted) return;
      if (reply._tag === "Success" && reply.value.type === "styleKits") {
        setState({
          environmentId: id,
          refreshCount: attempt,
          kits: reply.value.kits,
          entitlement: reply.value.entitlement,
          error: null,
        });
      } else {
        const error =
          reply._tag === "Failure"
            ? thrownErrorMessage(squashAtomCommandFailure(reply), messages)
            : null;
        setState({
          environmentId: id,
          refreshCount: attempt,
          kits: emptyKits,
          entitlement: defaultEntitlement,
          error: error ?? gt("Unable to load Style Kits."),
        });
      }
    },
  );

  const canLoad = active && access.canReadFiles;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load installed Style Kits and entitlements from the host.
  useEffect(() => {
    if (environmentId === null || !canLoad) return;
    const controller = new AbortController();
    void load(environmentId, refreshCount, controller.signal);
    return () => controller.abort();
  }, [environmentId, canLoad, refreshCount, load]);

  const current = state?.environmentId === environmentId ? state : null;

  async function mutateLibrary(
    action:
      | { readonly type: "importStyleKit"; readonly packageJson: string }
      | { readonly type: "deleteStyleKit"; readonly kitId: string; readonly version: number }
      | { readonly type: "setEntitlement"; readonly licenseKey: string | null },
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
    if (!environmentId) return { ok: false, message: gt("Connect to a host first.") };
    const reply = await run({ environmentId, input: { cwd: ".", action } });
    if (reply._tag === "Success" && reply.value.type === "styleKits") {
      setState({
        environmentId,
        refreshCount,
        kits: reply.value.kits,
        entitlement: reply.value.entitlement,
        error: null,
      });
      return { ok: true };
    }
    const message =
      reply._tag === "Failure"
        ? (thrownErrorMessage(squashAtomCommandFailure(reply), messages) ??
          gt("Style Kit operation failed."))
        : gt("Style Kit operation failed.");
    return { ok: false, message };
  }

  async function exportPackage(kitId: string, version?: number) {
    if (!environmentId) return null;
    const reply = await run({
      environmentId,
      input: {
        cwd: ".",
        action: { type: "exportStyleKit", kitId, ...(version !== undefined ? { version } : {}) },
      },
    });
    if (reply._tag === "Success" && reply.value.type === "styleKitPackage") {
      return { fileName: reply.value.fileName, packageJson: reply.value.packageJson };
    }
    return null;
  }

  return {
    kits: canLoad ? (current?.kits ?? emptyKits) : emptyKits,
    entitlement: canLoad ? (current?.entitlement ?? defaultEntitlement) : defaultEntitlement,
    error: access.error ?? (canLoad ? current?.error : null),
    pending: active && (access.isPending || (canLoad && current?.refreshCount !== refreshCount)),
    refresh: () => setRefreshCount((count) => count + 1),
    importPackage: (packageJson: string) =>
      mutateLibrary({ type: "importStyleKit", packageJson }),
    deletePackage: (kitId: string, version: number) =>
      mutateLibrary({ type: "deleteStyleKit", kitId, version }),
    activateLicense: (licenseKey: string | null) =>
      mutateLibrary({ type: "setEntitlement", licenseKey }),
    exportPackage,
  };
}
