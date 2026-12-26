import {
  MOTION_FPS,
  MOTION_MAX_CAPTION_CHARS,
  MOTION_MAX_CAPTIONS,
  MOTION_MAX_FRAMES,
  type MotionAudioClip,
  type MotionCaption,
  type MotionCaptionStyle,
} from "@t3tools/contracts";

type CaptionAudio = Pick<
  MotionAudioClip,
  "lane" | "id" | "captionSourceId" | "startFrame" | "inFrame" | "outFrame"
>;
export type PlacedMotionCaption = Omit<MotionCaption, "sourceId">;

export const motionCaptionColors = { white: "#ffffff", gold: "#f7d99a" } as const satisfies Record<
  MotionCaptionStyle,
  string
>;

export const motionFrameMs = (frame: number) => Math.round((frame * 1000) / MOTION_FPS);

export function placeMotionCaptions(
  captions: readonly MotionCaption[],
  audio: readonly CaptionAudio[],
  durationFrames: number,
): PlacedMotionCaption[] {
  const durationMs = motionFrameMs(durationFrames);
  const voice = new Map<string, CaptionAudio[]>();
  for (const clip of audio) {
    if (clip.lane !== "voice") continue;
    const source = clip.captionSourceId ?? clip.id;
    const clips = voice.get(source) ?? [];
    clips.push(clip);
    voice.set(source, clips);
  }
  const placed: PlacedMotionCaption[] = [];
  for (const { sourceId, id, text, startMs, endMs } of captions) {
    if (!text.trim()) continue;
    const spans = sourceId
      ? (voice.get(sourceId) ?? []).flatMap(({ inFrame, outFrame, startFrame }) => {
          const start = Math.max(startMs, motionFrameMs(inFrame));
          const end = Math.min(endMs, motionFrameMs(outFrame));
          const offset = motionFrameMs(startFrame - inFrame);
          return end > start ? [{ startMs: start + offset, endMs: end + offset }] : [];
        })
      : [{ startMs, endMs }];
    let previous: PlacedMotionCaption | undefined;
    for (const span of spans.sort((a, b) => a.startMs - b.startMs)) {
      const start = Math.max(0, span.startMs);
      const end = Math.min(durationMs, span.endMs);
      if (start >= end) continue;
      if (previous && start <= previous.endMs + 1) {
        previous = { id, text, startMs: previous.startMs, endMs: Math.max(previous.endMs, end) };
        placed[placed.length - 1] = previous;
      } else {
        previous = { id, text, startMs: start, endMs: end };
        placed.push(previous);
      }
    }
  }
  return placed.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

const timing =
  /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})$/;
const invalidControl = /[\u0000-\u0008\u000B-\u001F\u007F]/;

export function parseMotionSrt(contents: string, newId: () => string): MotionCaption[] {
  const normalized = contents
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  const blocks = normalized ? normalized.split(/\n[\t ]*\n+/) : [];
  if (blocks.length > MOTION_MAX_CAPTIONS) throw new Error("Too many subtitles.");
  const ms = ([hours, minutes, seconds, fraction]: number[]) =>
    ((hours! * 60 + minutes!) * 60 + seconds!) * 1000 + fraction!;
  return blocks.map((block) => {
    const lines = block.split("\n");
    if (/^\d+$/.test(lines[0]?.trim() ?? "")) lines.shift();
    const times = timing
      .exec(lines.shift()?.trim() ?? "")
      ?.slice(1)
      .map(Number);
    const text = lines.join("\n").trim();
    if (!times || [1, 2, 5, 6].some((index) => times[index]! > 59))
      throw new Error("Invalid subtitle timecode.");
    const startMs = ms(times.slice(0, 4));
    const endMs = ms(times.slice(4));
    if (
      startMs >= endMs ||
      endMs > motionFrameMs(MOTION_MAX_FRAMES) ||
      !text ||
      text.length > MOTION_MAX_CAPTION_CHARS ||
      invalidControl.test(text)
    )
      throw new Error("Invalid subtitle range or text.");
    return { id: newId(), startMs, endMs, text };
  });
}

export function motionCaptionClock(ms: number) {
  const pad = (value: number, width: number) => String(Math.floor(value)).padStart(width, "0");
  return `${pad(ms / 3600000, 2)}:${pad((ms / 60000) % 60, 2)}:${pad((ms / 1000) % 60, 2)},${pad(ms % 1000, 3)}`;
}

export function motionCaptionReadingHint(caption: {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}): "brief" | "dense" | null {
  const duration = caption.endMs - caption.startMs;
  if (duration < 800) return "brief";
  // Allow roughly 10 CJK or 20 Latin characters per second in mixed subtitles.
  let units = 0;
  for (const char of caption.text) {
    if (/[\s\p{M}]/u.test(char)) continue;
    units += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char)
      ? 2
      : 1;
    if (units * 50 > duration) return "dense";
  }
  return null;
}

export function formatMotionSrt(captions: readonly PlacedMotionCaption[]) {
  return captions
    .map(
      ({ startMs, endMs, text }, index) =>
        `${index + 1}\n${motionCaptionClock(startMs)} --> ${motionCaptionClock(endMs)}\n${text.replace(/\n[\t ]*\n+/g, "\n")}\n`,
    )
    .join("\n");
}
