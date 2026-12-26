import { MOTION_FPS, type MotionAudioAnalysis } from "@t3tools/contracts";
import { memo } from "react";
import { cn } from "../../lib/utils";

export function placedSoundtrackBeats(
  times: readonly number[],
  clip: { readonly startFrame: number; readonly inFrame: number; readonly outFrame: number },
  minFrame: number,
  maxFrame: number,
) {
  const offset = clip.startFrame - clip.inFrame;
  const start = Math.max(clip.inFrame, minFrame - offset);
  const end = maxFrame - offset;
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid]! * MOTION_FPS < start) lo = mid + 1;
    else hi = mid;
  }
  const frames: number[] = [];
  for (let index = lo; index < times.length; index++) {
    const sourceFrame = times[index]! * MOTION_FPS;
    if (sourceFrame >= clip.outFrame || sourceFrame > end) break;
    frames.push(offset + sourceFrame);
  }
  return frames;
}

export const MewqAudioWaveform = memo(function MewqAudioWaveform({
  signal,
  legacyPeaks,
  frames,
  startFrame,
  inFrame,
  outFrame,
  minFrame,
  maxFrame,
  pixelsPerFrame,
  showBeats,
}: {
  signal: MotionAudioAnalysis | undefined;
  legacyPeaks: readonly number[] | undefined;
  frames: number;
  startFrame: number;
  inFrame: number;
  outFrame: number;
  minFrame: number;
  maxFrame: number;
  pixelsPerFrame: number;
  showBeats: boolean;
}) {
  const length = outFrame - inFrame;
  const from = Math.max(inFrame, inFrame + minFrame - startFrame);
  const to = Math.min(outFrame, inFrame + maxFrame - startFrame);
  if (to <= from || pixelsPerFrame <= 0) return null;
  const decoded = signal ? atob(signal.peaks) : "";
  const count = decoded.length || legacyPeaks?.length || 0;
  if (!count) return null;
  const samplesPerFrame = decoded.length ? 1 : count / frames;
  const step = 2 ** Math.ceil(Math.log2(Math.max(1 / samplesPerFrame, 3 / pixelsPerFrame)));
  const bars: string[] = [];
  for (let frame = Math.floor(from / step) * step; frame < to; frame += step) {
    const start = Math.max(frame, inFrame);
    const end = Math.min(frame + step, outFrame);
    const begin = Math.floor(start * samplesPerFrame);
    const after = Math.min(count, Math.ceil(end * samplesPerFrame));
    if (begin >= after) continue;
    let peak = 0;
    for (let index = begin; index < after; index++) {
      peak = Math.max(
        peak,
        decoded.length ? decoded.charCodeAt(index) / 255 : (legacyPeaks?.[index] ?? 0),
      );
    }
    const x = (start + end) / 2 - inFrame;
    const height = Math.max(3, Math.round(Math.sqrt(peak) * 96));
    bars.push(`M${x} ${50 - height / 2}v${height}`);
  }
  const clip = { startFrame, inFrame, outFrame };
  const markers = new Map<number, { frame: number; strong: boolean }>();
  if (showBeats && signal) {
    const add = (times: readonly number[], strong: boolean) => {
      for (const frame of placedSoundtrackBeats(times, clip, minFrame, maxFrame)) {
        const bin = Math.round((frame * pixelsPerFrame) / 5);
        const current = markers.get(bin);
        if (!current || (!current.strong && strong)) markers.set(bin, { frame, strong });
      }
    };
    add(signal.hits, true);
    add(signal.soft, false);
  }
  return (
    <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <svg
        className="absolute inset-x-0 bottom-0 h-5 w-full text-white/60"
        viewBox={`0 0 ${length} 100`}
        preserveAspectRatio="none"
      >
        <path
          data-motion-waveform={step}
          d={bars.join("")}
          fill="none"
          stroke="currentColor"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {[...markers.values()]
        .sort((a, b) => a.frame - b.frame)
        .map(({ frame, strong }) => (
          <span
            key={frame}
            data-motion-beat-frame={frame.toFixed(2)}
            className={cn(
              "absolute inset-y-0 border-l",
              strong ? "border-mewq-accent" : "border-white/35",
            )}
            style={{ left: `${(100 * (frame - startFrame)) / length}%` }}
          />
        ))}
    </span>
  );
});
