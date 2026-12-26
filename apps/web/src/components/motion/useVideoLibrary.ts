import { type EnvironmentId, type MotionTimelineResult, type ThreadId } from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { motionWorkspaceCommand } from "./motionWorkspaceRpc";

type Page = Extract<MotionTimelineResult, { type: "videoLibrary" }>;
export type VideoLibraryItem = Page["items"][number] & { environmentId: EnvironmentId };

export function useVideoLibrary() {
  const ids = useConnectedEnvironmentIds();
  const run = useAtomCommand(motionWorkspaceCommand, { reportFailure: false });
  type Host = {
    items: readonly VideoLibraryItem[];
    next: ThreadId | undefined;
    pending: boolean;
    failed: boolean;
    incomplete: boolean;
  };
  const [hosts, setHosts] = useState(new Map<EnvironmentId, Host>());
  const [connected, setConnected] = useState(ids);
  if (connected !== ids) {
    setConnected(ids);
    setHosts(new Map());
  }
  const session = useRef<AbortController | null>(null);
  const fetchPage = useStableCallback(
    async (environmentId: EnvironmentId, signal: AbortSignal, previous?: Host) => {
      const after = previous?.next;
      const baseline = previous ?? { items: [], next: undefined, failed: false, incomplete: false };
      if (previous)
        setHosts((current) => new Map(current).set(environmentId, { ...baseline, pending: true }));
      const reply = await run(
        {
          environmentId,
          input: { cwd: ".", action: { type: "videoLibrary", ...(after && { after }) } },
        },
        { signal },
      ).catch(() => null);
      if (signal.aborted) return;
      const page =
        reply?._tag === "Success" && reply.value.type === "videoLibrary" ? reply.value : null;
      const mark = "mewq.library.first-page";
      if (page && !after && !performance.getEntriesByName(mark).length) performance.mark(mark);
      const items = new Map(
        (after ? baseline.items : []).map((item) => [
          JSON.stringify([item.threadId, item.video.id]),
          item,
        ]),
      );
      for (const item of page?.items ?? [])
        items.set(JSON.stringify([item.threadId, item.video.id]), { ...item, environmentId });
      const host = page
        ? {
            items: [...items.values()],
            next: page.incomplete ? undefined : page.next,
            failed: !!page.partial,
            incomplete: !!page.incomplete,
            pending: false,
          }
        : { ...baseline, pending: false, failed: true };
      setHosts((current) => new Map(current).set(environmentId, host));
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch each connected host's authorized video index.
  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    for (const id of ids) void fetchPage(id, controller.signal);
    return () => controller.abort();
  }, [ids, fetchPage]);
  const ready = [...hosts].filter(
    ([, host]) => !host.pending && (host.next || host.incomplete || host.failed),
  );
  function load() {
    const signal = session.current?.signal;
    if (signal && !signal.aborted) for (const [id, host] of ready) void fetchPage(id, signal, host);
  }
  const values = [...hosts.values()];
  const videos = values
    .flatMap((host) => host.items)
    .filter((item) => item.video.versions[0])
    .sort(
      (a, b) =>
        b.video.versions[0]!.updatedAt.localeCompare(a.video.versions[0]!.updatedAt) ||
        a.environmentId.localeCompare(b.environmentId) ||
        a.threadId.localeCompare(b.threadId) ||
        a.video.id.localeCompare(b.video.id),
    );
  return {
    videos,
    load,
    pending: hosts.size < ids.length || values.some((host) => host.pending),
    failed: values.some((host) => host.failed),
    incomplete: values.some((host) => host.incomplete),
    hasMore: ready.length > 0,
  };
}
