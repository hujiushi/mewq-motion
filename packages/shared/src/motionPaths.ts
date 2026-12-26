import { sha256 } from "@noble/hashes/sha2";

export interface MotionVideoTarget {
  readonly videoId: string;
  readonly videoRevisionId: string;
}

const scopedKey = /^mewq\x00([a-z0-9-]{1,64})\x00([a-z0-9-]{1,64})\x00([\s\S]+)$/;

// The scoped key is internal to the local media pipeline. Requests retain the real thread ID.
export function scopeMotionWorkspace(threadId: string, target?: MotionVideoTarget): string {
  if (!target || (target.videoId === "legacy" && target.videoRevisionId === "initial"))
    return threadId;
  const key = `mewq\0${target.videoId}\0${target.videoRevisionId}\0${threadId}`;
  if (!scopedKey.test(key)) throw new Error("Invalid video workspace identity.");
  return key;
}

export function unwrapMotionWorkspace(key: string) {
  const scoped = scopedKey.exec(key);
  return scoped
    ? { threadId: scoped[3]!, target: { videoId: scoped[1]!, videoRevisionId: scoped[2]! } }
    : { threadId: key };
}

export function motionSessionDirectory(threadId: string): string {
  const scope = unwrapMotionWorkspace(threadId);
  const hash = Array.from(sha256(new TextEncoder().encode(scope.threadId)).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const base = `.mewq-motion/sessions/${hash}`;
  return scope.target
    ? `${base}/videos/${scope.target.videoId}/${scope.target.videoRevisionId}`
    : base;
}

export function motionEngravingDirectory(key: string): string {
  const relative = motionSessionDirectory(key).slice(".mewq-motion/sessions/".length);
  return `.mewq-motion/engraving/${relative}`;
}
