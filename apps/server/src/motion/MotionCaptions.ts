import {
  MOTION_FPS,
  MOTION_MAX_CAPTIONS,
  MOTION_MAX_CAPTION_CHARS,
  MOTION_MAX_FRAMES,
  MotionTimelineError,
  type MotionTimelineCommand,
  type MotionTranscribeCaptions,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import type { SpeechService } from "../speech/SpeechService.ts";
import { readMotionNarration } from "./MotionWorkspace.ts";

export const transcribeMotionCaptions = Effect.fn("Motion.transcribeCaptions")(function* (
  input: MotionTimelineCommand,
  action: MotionTranscribeCaptions,
  stateDir: string,
  speech: SpeechService["Service"],
) {
  const pcm = yield* Effect.tryPromise({
    try: (signal) => readMotionNarration(input, action.path, stateDir, signal),
    catch: (cause) =>
      new MotionTimelineError({
        message: cause instanceof Error ? cause.message : "Could not read the narration.",
      }),
  });
  const glossary = action.glossary?.trim();
  const prompt = glossary
    ? `${action.language === "zh" ? "参考术语：" : "Known terms: "}${glossary}`
    : undefined;
  const segments = yield* speech
    .transcribeLocalSegments(
      pcm,
      `handy-computer/whisper-${action.model}-gguf`,
      action.language,
      prompt,
    )
    .pipe(Effect.mapError((error) => new MotionTimelineError({ message: error.message })));
  const duration = Math.min(Math.round(pcm.length / 16), (1000 * MOTION_MAX_FRAMES) / MOTION_FPS);
  const captions = segments.flatMap(({ t0Ms, t1Ms, text }) => {
    const startMs = Math.max(0, Math.round(t0Ms));
    const endMs = Math.min(duration, Math.round(t1Ms));
    const line = text.trim().slice(0, MOTION_MAX_CAPTION_CHARS);
    return startMs < endMs && line
      ? [{ id: uuidV4Unsafe(), startMs, endMs, text: line, sourceId: action.sourceId }]
      : [];
  });
  if (captions.length > MOTION_MAX_CAPTIONS)
    return yield* new MotionTimelineError({
      message: "The model returned too many subtitle cues.",
    });
  return { type: "captions" as const, captions };
});
