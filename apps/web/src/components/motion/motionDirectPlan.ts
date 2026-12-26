import type { MotionBeats } from "@t3tools/shared/motionBeats";
import type { Shot } from "./motionReference";
import type { MotionLook } from "./motionLooks";

export const directFps = 30;
export const directLimit = 300;
export type DirectStyle = "moon" | "wave" | "pulse" | "drive";

export interface DirectVideo {
  readonly style: DirectStyle | "cut";
  readonly title: string;
  readonly lines: readonly string[];
  readonly portrait: boolean;
  readonly music?: File | undefined;
  readonly media: readonly File[];
  readonly shots?: readonly Shot[] | undefined;
  readonly look?: MotionLook | undefined;
}

export function splitMedia(files: readonly File[]) {
  return {
    visuals: files.filter((file) => /^(video|image)\//.test(file.type)),
    songs: files.filter((file) => file.type.startsWith("audio/")),
  };
}

// Round cumulative positions, not individual clips. A hundred uneven cuts should still
// finish on the same frame as their combined duration.
export function referenceFramesAtCuts(shots: readonly Shot[]) {
  const cuts = [0];
  let seconds = 0;
  for (const shot of shots) {
    if (!shot.selected) continue;
    const duration = shot.end - shot.start;
    if (!Number.isFinite(duration) || duration <= 0) return [];
    seconds += duration;
    // Repeated decimal subtractions can otherwise move a half-frame tie one frame earlier.
    const frame = Math.round(seconds * directFps + 1e-8);
    if (frame <= cuts[cuts.length - 1]! || frame > directFps * directLimit) return [];
    cuts.push(frame);
  }
  return cuts.length > 1 ? cuts : [];
}

// Use the strongest nearby onset for each picture change. With sparse or silent
// audio, keep a steady edit and avoid inventing an audio pulse.
export function musicFramesAtCuts(
  beats: MotionBeats,
  assetCount: number,
  pace?: MotionLook["pace"],
) {
  const frames = Math.round(beats.durationSeconds * directFps);
  if (!Number.isFinite(frames) || frames < 1 || frames > directLimit * directFps) return [];
  if (!assetCount) return [0, frames];
  const interval = pace === "fast" ? 1 : pace === "calm" ? 4 : 2;
  const count = Math.min(
    Math.max(1, Math.floor(beats.durationSeconds / 0.5)),
    Math.max(assetCount, Math.round(beats.durationSeconds / interval)),
  );
  const cuts = [0];
  const spacing = frames / count;
  const search = Math.min(0.28 * spacing, 0.45 * directFps);
  for (let index = 1; index < count; index++) {
    const target = index * spacing;
    let chosen = Math.round(target);
    let best = Infinity;
    for (const points of [beats.hits, beats.soft]) {
      for (const seconds of points) {
        const frame = Math.ceil(seconds * directFps);
        const distance = Math.abs(frame - target);
        if (distance <= search && distance < best) {
          best = distance;
          chosen = frame;
        }
      }
      if (best < Infinity) break;
    }
    cuts.push(chosen);
  }
  cuts.push(frames);
  return cuts;
}

export function mediaWindow(duration: number, length: number, index: number, uses: number) {
  const span = Math.min(duration, length);
  const offset = uses === 1 ? 0.5 : index / (uses - 1);
  return { start: (duration - span) * offset, speed: span / length };
}

export interface SoundMap {
  readonly hits: readonly number[];
  readonly soft: readonly number[];
  readonly envelope: { readonly rms: readonly number[]; readonly bass: readonly number[] };
  readonly envelope_hz: number;
}

export function soundAt(map: SoundMap, seconds: number) {
  function decay(values: readonly number[], rate: number) {
    const last = values.findLast((point) => point <= seconds);
    return last === undefined ? 0 : Math.exp(-rate * (seconds - last));
  }
  const pos = seconds * map.envelope_hz;
  const i = Math.floor(pos);
  const at = (values: readonly number[]) => {
    const a = values[i] ?? 0;
    return a + ((values[i + 1] ?? a) - a) * (pos - i);
  };
  return {
    hit: decay(map.hits, 9),
    tap: decay(map.soft, 14),
    level: at(map.envelope.rms),
    bass: at(map.envelope.bass),
  };
}
