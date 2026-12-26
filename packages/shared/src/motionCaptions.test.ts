import { expect, it } from "vite-plus/test";
import { formatMotionSrt, parseMotionSrt, placeMotionCaptions } from "./motionCaptions.ts";

it("reads and writes UTF-8 subtitles with millisecond precision", () => {
  const srt = "\uFEFF1\r\n00:00:00,125 --> 00:00:02,080\r\n周瑜\r\n火烧赤壁\r\n\r\n";
  const captions = parseMotionSrt(srt, () => "first");
  expect(captions).toEqual([{ id: "first", startMs: 125, endMs: 2080, text: "周瑜\n火烧赤壁" }]);
  expect(formatMotionSrt(captions)).toBe("1\n00:00:00,125 --> 00:00:02,080\n周瑜\n火烧赤壁\n");
  expect(() => parseMotionSrt("1\n00:00:01,000 --> 00:00:00,900\n周瑜", () => "first")).toThrow();
});

it("maps linked subtitles over split, trimmed, moved and removed voice clips", () => {
  const cues = [{ id: "spoken", startMs: 650, endMs: 1600, text: "周瑜", sourceId: "voice" }];
  const original = {
    lane: "voice" as const,
    id: "voice",
    startFrame: 0,
    inFrame: 21,
    outFrame: 30,
  };
  const moved = {
    ...original,
    id: "right",
    captionSourceId: "voice",
    startFrame: 60,
    inFrame: 30,
    outFrame: 48,
  };
  expect(placeMotionCaptions(cues, [original, moved], 100)).toEqual([
    { id: "spoken", startMs: 0, endMs: 300, text: "周瑜" },
    { id: "spoken", startMs: 2000, endMs: 2600, text: "周瑜" },
  ]);
  expect(placeMotionCaptions(cues, [], 100)).toEqual([]);
});
