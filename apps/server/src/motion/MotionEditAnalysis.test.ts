import { expect, it } from "@effect/vitest";
import {
  analysisFrames,
  describeFrame,
  musicHitFrames,
  suggestBeatTrims,
} from "./MotionEditAnalysis.ts";

const video = ["a", "b", "c"].map((id) => ({ id, sceneId: id, inFrame: 10, outFrame: 40 }));

it("samples every shot and maps a cut to the first source frame of the next clip", () => {
  expect(analysisFrames(video)).toEqual([15, 45, 75]);
  expect(analysisFrames(video, [30, 29, 30])).toEqual([29, 30]);
  expect(describeFrame(video, 30)).toEqual({ clipId: "b", sourceFrame: 10 });
  expect(() => analysisFrames(video, [90])).toThrow(/inside/);
  expect(() => analysisFrames(video, [])).toThrow();
});
it("anchors a trimmed music track and accounts for earlier trims without touching the ending", () => {
  const hits = musicHitFrames(
    {
      id: "music",
      lane: "music",
      path: ".mewq-motion/renders/audio-aaaaaaaaaaaaaaaaaaaaaaaa.m4a",
      label: "Beat",
      peaks: [],
      frames: 120,
      volume: 1,
      inFrame: 30,
      outFrame: 100,
      startFrame: 12,
    },
    [0.25, 1, 1.5, 2.4, 3.5],
    90,
  );
  expect(hits).toEqual([12, 27, 54]);
  expect(suggestBeatTrims(video, hits)).toEqual([
    { type: "trim", clipId: "a", outFrame: 37 },
    { type: "trim", clipId: "b", outFrame: 37 },
  ]);
  expect(suggestBeatTrims(video, [25, 60])).toEqual([]);
});
