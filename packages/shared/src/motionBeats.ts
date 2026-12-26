const secondsPerBucket = 0.01;
const minimumSpacing = 0.16;
export const MOTION_BEAT_SAMPLE_RATE = 11_025;

export function analyzeMotionBeats(channels: readonly Float32Array[], sampleRate: number) {
  const length = channels[0]?.length ?? 0;
  const durationSeconds = length / sampleRate;
  const hop = Math.max(1, Math.round(sampleRate * secondsPerBucket));
  const envelope: number[] = [];
  let lowPass = 0;
  let previous = 0;
  for (let start = 0; start < length; start += hop) {
    let bass = 0;
    let edge = 0;
    const end = Math.min(start + hop, length);
    for (let offset = start; offset < end; offset++) {
      let sample = 0;
      for (const channel of channels) sample += channel[offset] ?? 0;
      sample /= channels.length;
      lowPass += 0.12 * (sample - lowPass);
      bass += lowPass * lowPass;
      edge += Math.abs(sample - previous);
      previous = sample;
    }
    envelope.push(Math.sqrt(bass / (end - start)) + (2 * edge) / (end - start));
  }
  const novelty = envelope.map((value, index) => Math.max(0, value - (envelope[index - 1] ?? 0)));
  const sorted = [...novelty].sort((a, b) => a - b);
  const peak = sorted.at(-1) ?? 0;
  const noise = sorted[Math.floor(sorted.length * 0.85)] ?? 0;
  const threshold = Math.max(0.002, peak * 0.09, noise * 2.5);
  const candidates: { seconds: number; strength: number }[] = [];
  for (const [index, strength] of novelty.entries()) {
    if (
      strength < threshold ||
      strength < (novelty[index - 1] ?? 0) ||
      strength <= (novelty[index + 1] ?? 0)
    )
      continue;
    const seconds = Math.round((index * hop * 1_000) / sampleRate) / 1_000;
    const last = candidates.at(-1);
    if (last && seconds - last.seconds < minimumSpacing) {
      if (strength > last.strength) candidates[candidates.length - 1] = { seconds, strength };
    } else candidates.push({ seconds, strength });
  }
  const strengths = candidates.map(({ strength }) => strength).sort((a, b) => a - b);
  const strongThreshold = strengths[Math.floor(strengths.length * 0.65)] ?? Infinity;
  const hits: number[] = [];
  const soft: number[] = [];
  for (const { seconds, strength } of candidates) {
    (strength >= strongThreshold ? hits : soft).push(seconds);
  }
  return { durationSeconds, hits, soft };
}

export function alignMotionBeatToFrame(seconds: number, fps = 30): number {
  return Math.round(seconds * fps) / fps;
}

export function findNearestMotionBeat(
  seconds: number,
  cues: readonly number[],
  maxDeltaSeconds = 2 / 30,
): { readonly cue: number; readonly deltaSeconds: number } | null {
  let best: { cue: number; deltaSeconds: number } | null = null;
  for (const cue of cues) {
    const deltaSeconds = Math.abs(cue - seconds);
    if (deltaSeconds <= maxDeltaSeconds && (!best || deltaSeconds < best.deltaSeconds)) {
      best = { cue, deltaSeconds };
    }
  }
  return best;
}

export type MotionBeats = ReturnType<typeof analyzeMotionBeats>;
