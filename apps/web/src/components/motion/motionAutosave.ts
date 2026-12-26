import { MotionTimeline, type MotionTimeline as Timeline } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

const readTimeline = Schema.decodeUnknownSync(Schema.fromJsonString(MotionTimeline));
type SaveStatus = "idle" | "pending" | "saving" | "saved" | "failed";
const idleDelay = 1500;
const maxWait = 8000;

export function recoverMotionEdit(key: string): Timeline | null {
  try {
    const value = localStorage.getItem(key);
    return value ? readTimeline(value) : null;
  } catch {
    return null;
  }
}

export function createMotionAutosave(key: string, save: (timeline: Timeline) => Promise<boolean>) {
  let status: SaveStatus = "idle";
  let pending: Timeline | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let recovery: { timeline: Timeline; json: string } | null = null;
  let operation: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  function change(next: SaveStatus) {
    if (status === next) return;
    status = next;
    for (const notify of listeners) notify();
  }
  function checkpoint() {
    if (!pending || recovery?.timeline === pending) return;
    try {
      const json = JSON.stringify(pending);
      localStorage.setItem(key, json);
      recovery = { timeline: pending, json };
    } catch {
      // The project save can still succeed without local recovery.
    }
  }
  function cancelTimers() {
    clearTimeout(idleTimer);
    clearTimeout(deadline);
    idleTimer = deadline = undefined;
  }
  async function write(value: Timeline) {
    if (!(await save(value).catch(() => false))) {
      pending ??= value;
      checkpoint();
      change("failed");
      return false;
    }
    if (!pending && recovery) {
      try {
        if (localStorage.getItem(key) === recovery.json) localStorage.removeItem(key);
      } catch {
        // The project write has already succeeded.
      }
      recovery = null;
    }
    change(pending ? "pending" : "saved");
    return true;
  }
  async function drain(force: boolean): Promise<boolean> {
    while (operation || pending) {
      if (!force && idleTimer !== undefined) return true;
      cancelTimers();
      // Page close cannot wait for an earlier request to finish.
      checkpoint();
      if (!operation && pending) {
        const value = pending;
        pending = null;
        operation = Promise.resolve()
          .then(() => write(value))
          .finally(() => {
            operation = null;
          });
        change("saving");
      }
      if (!(await operation)) return false;
    }
    return true;
  }
  function saveBatch() {
    cancelTimers();
    void drain(false);
  }
  return {
    getStatus: () => status,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    schedule(timeline: Timeline) {
      pending = timeline;
      if (!operation) change("pending");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(saveBatch, idleDelay);
      deadline ??= setTimeout(saveBatch, maxWait);
    },
    flush: () => drain(true),
  };
}
