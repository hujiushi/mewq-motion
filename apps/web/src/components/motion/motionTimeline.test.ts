import { describe, expect, it } from "vite-plus/test";
import { type MotionTimeline } from "@t3tools/contracts";

import {
  editMotionRange,
  editTimelineAudio,
  locateTimelineFrame,
  motionClock,
  motionRulerScale,
  quantizeMotionSeek,
  placeTimelineClips,
  splitTimeline,
  splitTimelineClip,
  timelineAudio,
  trimMotionClip,
} from "./motionTimeline";

describe("Motion timeline", () => {
  it("keeps label intervals readable and shows every frame at editing zoom", () => {
    expect(motionRulerScale(189, 1_200)).toMatchObject({ unit: "frames", major: 10, minor: 1 });
    expect(motionRulerScale(9_150, 1_100).unit).toBe("seconds");
    expect(motionRulerScale(9_150, 9_150 * 100)).toMatchObject({
      unit: "milliseconds",
      major: 20,
      minor: 2,
    });
  });

  it("preserves two millisecond seeks including the final fractional video frame", () => {
    const start = quantizeMotionSeek(29.94, 30);
    expect(motionClock(start)).toBe("00:00.998");
    expect(
      locateTimelineFrame(
        placeTimelineClips([{ id: "clip", sceneId: "clip", inFrame: 0, outFrame: 30 }]),
        start,
      )?.sourceFrame,
    ).toBeCloseTo(start);
    expect(motionClock(quantizeMotionSeek(30.061, 60))).toBe("00:01.002");
  });
  it("snaps either edge to a valid playhead frame without stretching a move", () => {
    const clip = { startFrame: 10, endFrame: 30 };
    const snap = { frame: 40, tolerance: 2 };
    expect(editMotionRange(clip, "move", 9, 60, snap)).toEqual({
      startFrame: 20,
      endFrame: 40,
      snapped: true,
    });
    expect(editMotionRange(clip, "move", 31, 60, snap)).toEqual({
      startFrame: 40,
      endFrame: 60,
      snapped: true,
    });
    expect(editMotionRange(clip, "move", 6.2, 60, snap)).toEqual({
      startFrame: 16,
      endFrame: 36,
      snapped: false,
    });
    expect(editMotionRange(clip, "end", 8, 60, snap)).toEqual({
      startFrame: 10,
      endFrame: 40,
      snapped: true,
    });
    expect(editMotionRange(clip, "start", 28, 60, snap)).toEqual({
      startFrame: 29,
      endFrame: 30,
      snapped: false,
    });
  });
  const clips = [
    { id: "a", sceneId: "a", inFrame: 12, outFrame: 72 },
    { id: "b", sceneId: "b", inFrame: 6, outFrame: 36 },
  ];

  it("uses trimmed clip lengths to find the matching source frame during seek", () => {
    const placed = placeTimelineClips(clips);
    expect(locateTimelineFrame(placed, 59)?.clip.id).toBe("a");
    expect(locateTimelineFrame(placed, 60)).toMatchObject({ clip: { id: "b" }, sourceFrame: 6 });
    expect(locateTimelineFrame(placed, 90)).toMatchObject({ clip: { id: "b" }, sourceFrame: 35 });
  });

  it("splits one clip at the timeline playhead without shifting the rest of the edit", () => {
    const result = splitTimelineClip(clips, "a", 20, "new");
    expect(result).toEqual([
      { id: "a", sceneId: "a", inFrame: 12, outFrame: 32 },
      { id: "new", sceneId: "a", inFrame: 32, outFrame: 72 },
      clips[1],
    ]);
    expect(splitTimelineClip(clips, "b", 60, "new")).toBe(clips);
  });

  const timeline: MotionTimeline = {
    version: 1,
    sourceVolume: 1,
    video: clips.map((clip) => ({
      ...clip,
      media: {
        path: ".mewq-motion/renders/master.mp4",
        startFrame: 90,
        frames: 90,
        title: clip.id,
      },
    })),
    audio: [
      {
        lane: "voice",
        id: "voice",
        label: "Voice",
        path: ".mewq-motion/renders/audio-000000000000000000000000.m4a",
        frames: 80,
        peaks: [],
        startFrame: 10,
        inFrame: 2,
        outFrame: 32,
        volume: 1,
        fadeIn: { startFrame: 2, endFrame: 24 },
      },
      {
        lane: "music",
        id: "music",
        label: "Music",
        path: ".mewq-motion/renders/audio-000000000000000000000000.m4a",
        frames: 80,
        peaks: [],
        startFrame: 20,
        inFrame: 3,
        outFrame: 40,
        volume: 1,
      },
    ],
    adjustments: [{ id: "adjustment", startFrame: 0, endFrame: 40, grade: { saturation: 0.6 } }],
  };

  it("splits selected ranges containing the playhead, retaining the source-time fade across the split", () => {
    const selections = ["a", "b", "voice", "music", "adjustment"];
    const next = splitTimeline(timeline, new Set(selections), 20, () => `new-${selections.pop()}`);
    expect(next.video.map(({ inFrame, outFrame }) => [inFrame, outFrame])).toEqual([
      [12, 32],
      [32, 72],
      [6, 36],
    ]);
    expect(
      next.audio
        .filter(({ lane }) => lane !== "source")
        .map(({ lane, inFrame, outFrame, startFrame, fadeIn }) => ({
          lane,
          inFrame,
          outFrame,
          startFrame,
          fadeIn,
        })),
    ).toEqual([
      {
        lane: "voice",
        startFrame: 10,
        inFrame: 2,
        outFrame: 12,
        fadeIn: { startFrame: 2, endFrame: 24 },
      },
      {
        lane: "voice",
        startFrame: 20,
        inFrame: 12,
        outFrame: 32,
        fadeIn: { startFrame: 2, endFrame: 24 },
      },
      { lane: "music", startFrame: 20, inFrame: 3, outFrame: 40 },
    ]);
    expect(next.adjustments?.map(({ startFrame, endFrame }) => [startFrame, endFrame])).toEqual([
      [0, 20],
      [20, 40],
    ]);
    expect(next.sourceAudioDetached).toBe(true);
    expect(next.audio.filter(({ lane }) => lane === "source")).toEqual(
      timelineAudio(timeline).filter(({ lane }) => lane === "source"),
    );
  });

  it("keeps original audio linked through video ripples until its first independent edit", () => {
    const sources = timelineAudio(timeline).filter(({ lane }) => lane === "source");
    expect(
      sources.map(({ startFrame, inFrame, outFrame }) => [startFrame, inFrame, outFrame]),
    ).toEqual([
      [0, 102, 162],
      [60, 96, 126],
    ]);
    const shortened = [trimMotionClip(timeline.video[0]!, 12, 52), timeline.video[1]!];
    expect(
      timelineAudio({ ...timeline, video: shortened }).find(({ id }) => id === sources[1]?.id)
        ?.startFrame,
    ).toBe(40);

    const detached = splitTimeline(timeline, new Set([sources[0]!.id]), 20, () => "new-source");
    expect(detached.sourceAudioDetached).toBe(true);
    const edited = editTimelineAudio(detached, "new-source", (clip) => ({
      ...clip,
      gainDb: -6,
      muted: true,
      pitch: 12,
    }));
    expect(
      timelineAudio({ ...edited, video: shortened }).filter(({ lane }) => lane === "source"),
    ).toMatchObject([
      { startFrame: 0, inFrame: 102, outFrame: 122 },
      { startFrame: 20, inFrame: 122, outFrame: 162, gainDb: -6, muted: true, pitch: 12 },
      { startFrame: 60, inFrame: 96, outFrame: 126 },
    ]);
  });
});
