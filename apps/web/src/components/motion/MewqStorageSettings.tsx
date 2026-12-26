import { type EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useMessages } from "gt-react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { shellEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

export function MewqStorageSettings({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const messages = useMessages();
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  const openFolder = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  const [directory, setDirectory] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useStableCallback(async (environmentId: EnvironmentId, signal: AbortSignal) => {
    const result = await run(
      { environmentId, input: { cwd: ".", action: { type: "storageSettings" } } },
      { signal },
    );
    if (!signal.aborted && result._tag === "Success" && result.value.type === "storageSettings") {
      setDirectory(result.value.directory);
    }
    if (!signal.aborted && result._tag === "Failure") {
      setStatus(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt("Failed to read the Motion work folder."),
      );
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the selected desktop server's persisted storage setting.
  useEffect(() => {
    const controller = new AbortController();
    void load(environmentId, controller.signal);
    return () => controller.abort();
  }, [environmentId, load]);
  async function save(next: string | null) {
    setBusy(true);
    setStatus("");
    const result = await run({
      environmentId,
      input: { cwd: ".", action: { type: "setStorageDirectory", directory: next } },
    });
    setBusy(false);
    if (result._tag === "Success" && result.value.type === "storageSettings")
      setDirectory(result.value.directory);
    if (result._tag === "Failure")
      setStatus(
        thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
          gt("Failed to change the Motion work folder."),
      );
  }
  return (
    <div className="space-y-3 px-4 py-3 text-sm">
      <p className="text-muted-foreground">
        <T>This folder is used for new works. Move an existing work from its workspace.</T>
      </p>
      <p className="break-all font-mono text-xs">
        {directory ?? (directory === undefined ? gt("Loading…") : gt("Use each project folder"))}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            const chosen = await window.desktopBridge?.pickFolder();
            if (chosen) await save(chosen);
          }}
        >
          <T>Choose work folder</T>
        </Button>
        {directory ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void openFolder({
                  environmentId,
                  input: { cwd: directory, editor: "file-manager" },
                })
              }
            >
              <T>Open work folder</T>
            </Button>
            <Button size="sm" variant="ghost-muted" disabled={busy} onClick={() => void save(null)}>
              <T>Use each project folder</T>
            </Button>
          </>
        ) : null}
      </div>
      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}
