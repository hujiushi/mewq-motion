import {
  MOTION_MAX_ADJUSTMENTS,
  MOTION_MAX_CAPTIONS,
  MOTION_MAX_IMPORTED_AUDIO_CLIPS,
  MOTION_MAX_SOURCE_AUDIO_CLIPS,
  MOTION_MAX_FRAMES,
  type MotionTimeline,
} from "@t3tools/contracts";
import { motionFrameMs } from "@t3tools/shared/motionCaptions";

type Span = { start: number; end: number; target: number };

function retainedSpans(before: MotionTimeline["video"], after: MotionTimeline["video"]) {
  let cursor = 0;
  const offsets = new Map<string, number>();
  for (const clip of before) {
    if (clip.inFrame >= clip.outFrame) throw new Error("Invalid video cut.");
    offsets.set(clip.id, cursor - clip.inFrame);
    cursor += clip.outFrame - clip.inFrame;
  }
  if (cursor > MOTION_MAX_FRAMES) throw new Error("Timeline exceeds frame limit.");
  const spans: Span[] = [];
  let duration = 0;
  for (const clip of after) {
    const offset = offsets.get(clip.id)!;
    const start = offset + clip.inFrame;
    const end = offset + clip.outFrame;
    const last = spans.at(-1);
    if (last?.end === start) last.end = end;
    else spans.push({ start, end, target: duration });
    duration += end - start;
  }
  return { spans: spans.sort((a, b) => a.start - b.start), duration };
}

function pieces(spans: Span[], from: number, to: number) {
  return spans.flatMap((span) => {
    const start = Math.max(from, span.start);
    const end = Math.min(to, span.end);
    return start < end ? [{ start, end, target: span.target + (start - span.start) }] : [];
  });
}

export function rippleMotionTracks(
  before: MotionTimeline,
  video: MotionTimeline["video"],
  reserved: Set<string>,
) {
  const ids = new Set<string>();
  for (const { id } of [
    ...before.video,
    ...before.audio,
    ...(before.captions ?? []),
    ...(before.adjustments ?? []),
  ]) {
    if (ids.has(id)) throw new Error("Cannot retime duplicate timeline IDs.");
    ids.add(id);
  }
  let serial = 0;
  function fragmentId(id: string, index: number) {
    if (!index) return id;
    let next;
    do {
      next = "ripple-" + ++serial;
    } while (reserved.has(next));
    reserved.add(next);
    return next;
  }

  const { spans, duration } = retainedSpans(before.video, video);
  const music = [{ start: 0, end: duration, target: 0 }];
  const sources = new Set<string>();
  const retained = new Set<string>();
  const audio = before.audio.flatMap((clip) => {
    if (
      clip.inFrame >= clip.outFrame ||
      clip.outFrame > clip.frames ||
      (clip.lane === "source" && !before.sourceAudioDetached)
    )
      throw new Error("Invalid audio cut or detached source.");
    const source = clip.captionSourceId ?? clip.id;
    const cuts = pieces(
      clip.lane === "music" ? music : spans,
      clip.startFrame,
      clip.startFrame + clip.outFrame - clip.inFrame,
    );
    if (clip.lane === "voice") {
      sources.add(source);
      if (cuts.length) retained.add(source);
    }
    // Export samples fades in asset frames, including fades crossing a split.
    return cuts.map(({ start, end, target }, index) => ({
      ...clip,
      id: fragmentId(clip.id, index),
      startFrame: target,
      inFrame: clip.inFrame + (start - clip.startFrame),
      outFrame: clip.inFrame + (end - clip.startFrame),
      ...(index && clip.lane === "voice" ? { captionSourceId: source } : {}),
    }));
  });
  const detached = audio.filter((c) => c.lane === "source").length;
  if (
    detached > MOTION_MAX_SOURCE_AUDIO_CLIPS ||
    audio.length - detached > MOTION_MAX_IMPORTED_AUDIO_CLIPS
  )
    throw new Error("Retiming exceeds audio clip limit.");

  const captions = (before.captions ?? []).flatMap((cue) => {
    if (cue.sourceId) {
      if (!sources.has(cue.sourceId))
        throw new Error("Cannot retime captions without their voice source.");
      return retained.has(cue.sourceId) ? [cue] : [];
    }
    return spans
      .flatMap(({ start, end, target }) => {
        const first = motionFrameMs(start);
        const last = motionFrameMs(end);
        const left = motionFrameMs(target);
        const right = motionFrameMs(target + end - start);
        if (cue.endMs <= first || cue.startMs >= last) return [];
        const startMs = left + Math.max(0, cue.startMs - first);
        const endMs = cue.endMs >= last ? right : Math.min(right, left + cue.endMs - first);
        if (startMs >= endMs)
          throw new Error("Cannot retime sub-frame captions without losing precision.");
        return [{ ...cue, startMs, endMs }];
      })
      .map((part, index) => ({ ...part, id: fragmentId(cue.id, index) }));
  });
  if (captions.length > MOTION_MAX_CAPTIONS) throw new Error("Retiming exceeds caption limit.");

  const adjustments = (before.adjustments ?? []).flatMap((layer) => {
    if (layer.startFrame >= layer.endFrame) throw new Error("Invalid adjustment range.");
    return pieces(spans, layer.startFrame, layer.endFrame).map(({ start, end, target }, index) => {
      if (
        (start !== layer.startFrame || end !== layer.endFrame) &&
        Object.values(layer.grade.keyframes ?? {}).some((points) => points.length)
      )
        throw new Error("Cannot cut a keyframed adjustment.");
      return {
        ...layer,
        id: fragmentId(layer.id, index),
        startFrame: target,
        endFrame: target + end - start,
      };
    });
  });
  if (adjustments.length > MOTION_MAX_ADJUSTMENTS)
    throw new Error("Retiming exceeds adjustment limit.");
  return { audio, captions, adjustments };
}
