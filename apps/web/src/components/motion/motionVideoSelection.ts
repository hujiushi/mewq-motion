import {
  MotionVideoTarget,
  type OrchestrationMessageContext,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const defaultMotionVideoTarget: MotionVideoTarget = {
  videoId: "legacy",
  videoRevisionId: "initial",
};

export function isSameMotionVideoTarget(
  left: MotionVideoTarget,
  right: MotionVideoTarget = defaultMotionVideoTarget,
) {
  return left.videoId === right.videoId && left.videoRevisionId === right.videoRevisionId;
}

const isMotionVideoTarget = Schema.is(MotionVideoTarget);

export function motionVideoTargetFromContext(context: OrchestrationMessageContext | undefined) {
  const record = context?.records.find(({ kind }) => kind === "mewq-motion-workflow");
  const payload = record && "payload" in record ? record.payload : undefined;
  if (
    typeof payload === "object" &&
    payload !== null &&
    "motionVideo" in payload &&
    isMotionVideoTarget(payload.motionVideo)
  )
    return payload.motionVideo;
  return undefined;
}

function key(ref: ScopedThreadRef) {
  return `mewq:video:${ref.environmentId}:${ref.threadId}`;
}

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(MotionVideoTarget));

export function readMotionVideoSelection(ref: ScopedThreadRef) {
  try {
    const value = localStorage.getItem(key(ref));
    return value ? decode(value) : undefined;
  } catch {
    return undefined;
  }
}

export function readMotionVideoMode(ref: ScopedThreadRef) {
  try {
    const mode = localStorage.getItem(`${key(ref)}:mode`);
    if (mode === "edit" || mode === "grade") return mode;
  } catch {
    // Default to the creation surface.
  }
  return "create";
}

export function saveMotionVideoSelection(
  ref: ScopedThreadRef,
  target: MotionVideoTarget,
  mode?: "create" | "edit" | "grade",
) {
  try {
    localStorage.setItem(
      key(ref),
      JSON.stringify({
        videoId: target.videoId,
        videoRevisionId: target.videoRevisionId,
      }),
    );
    if (mode) localStorage.setItem(`${key(ref)}:mode`, mode);
  } catch {
    // The selected version also stays available for the current view.
  }
}
