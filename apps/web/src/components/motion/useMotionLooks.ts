import { useSyncExternalStore } from "react";
import { decodeLooks, type SavedLook } from "./motionLooks";

const storageKey = "mewq:motion-looks:v1";
const eventName = "mewq:motion-looks-changed";
let cached: string | null = null;
let snapshot: readonly SavedLook[] = [];

function read() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw !== cached) {
      snapshot = decodeLooks(raw);
      cached = raw;
    }
    return snapshot;
  } catch {
    return snapshot;
  }
}

function subscribe(notify: () => void) {
  function otherWindow(event: StorageEvent) {
    if (!event.key || event.key === storageKey) notify();
  }
  window.addEventListener("storage", otherWindow);
  window.addEventListener(eventName, notify);
  return () => {
    window.removeEventListener("storage", otherWindow);
    window.removeEventListener(eventName, notify);
  };
}

export function useMotionLooks() {
  return useSyncExternalStore(subscribe, read, read);
}

function write(next: readonly SavedLook[]) {
  try {
    const data = JSON.stringify(next);
    if (decodeLooks(data).length !== next.length) return false;
    localStorage.setItem(storageKey, data);
    window.dispatchEvent(new Event(eventName));
    return true;
  } catch {
    return false;
  }
}

export function saveLook(item: SavedLook) {
  return write([item, ...read().filter((prev) => prev.id !== item.id)]);
}

export function deleteLook(id: string) {
  return write(read().filter((prev) => prev.id !== id));
}
