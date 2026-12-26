import { MotionEditOperations, type MotionTimeline } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import { applyMotionEdits } from "./MotionEdit.ts";

const clip = { id: "a", sceneId: "scene", inFrame: 10, outFrame: 60, brightness: 0.1 };
const timeline: MotionTimeline = {
  version: 1,
  video: [clip, { ...clip, id: "b" }],
  audio: [],
  sourceVolume: 1,
};

describe("motion edits", () => {
  it("targets IDs across successive source-frame cuts and reordering", () => {
    const result = applyMotionEdits(timeline, [
      { type: "split", clipId: "a", atFrame: 25, newClipId: "c" },
      { type: "trim", clipId: "c", inFrame: 30 },
      { type: "move", clipId: "a", toIndex: 2 },
      { type: "remove", clipId: "b" },
      { type: "grade", clipId: "c", grade: { contrast: 1.2 } },
    ]);
    expect(result.video).toEqual([
      { ...clip, id: "c", inFrame: 30, grade: { brightness: 0.1, contrast: 1.2 } },
      { ...clip, outFrame: 25 },
    ]);
    expect(timeline.video.map((c) => c.id)).toEqual(["a", "b"]);
  });
  const cue = { id: "cue", text: "old", sourceId: "music", startMs: 10, endMs: 200 };
  const audio = {
    id: "music",
    lane: "music" as const,
    path: ".mewq-motion/renders/audio-aaaaaaaaaaaaaaaaaaaaaaaa.m4a",
    label: "song",
    frames: 100,
    startFrame: 3,
    inFrame: 10,
    outFrame: 60,
    peaks: [],
    gainDb: 4,
    volume: 1,
    muted: true,
  };
  const source = { ...timeline, audio: [audio], captions: [cue] };
  it("requires a fresh split ID across tracks", () => {
    const layered = {
      ...source,
      adjustments: [{ id: "layer", startFrame: 0, endFrame: 40, grade: {} }],
    };
    const split = { type: "split", clipId: "a", atFrame: 25 } as const;
    for (const newClipId of ["music", "cue", "layer", "b"]) {
      expect(() => applyMotionEdits(layered, [{ ...split, newClipId }])).toThrow(/unused/);
    }
    expect(applyMotionEdits(layered, [{ ...split, newClipId: "c" }]).video).toHaveLength(3);
    expect(() =>
      applyMotionEdits(timeline, [
        { type: "remove", clipId: "b" },
        { ...split, newClipId: "b" },
        { type: "trim", clipId: "b", inFrame: 30 },
      ]),
    ).toThrow(/unused/);
  });
  it("preserves cue timing and uses source frames for trimmed audio", () => {
    const result = applyMotionEdits(source, [
      { type: "caption", captionId: "cue", text: "new" },
      { type: "audio", clipId: "music", volume: 0.5, fadeInFrames: 4, fadeOutFrames: 6 },
    ]);
    expect(result.captions).toEqual([{ ...cue, text: "new" }]);
    expect(result.audio[0]).toMatchObject({
      volume: 0.5,
      muted: true,
      fadeIn: { startFrame: 10, endFrame: 14 },
      fadeOut: { startFrame: 54, endFrame: 60 },
    });
    expect(result.audio[0]).not.toHaveProperty("gainDb");
    expect(audio.gainDb).toBe(4);
    expect(
      applyMotionEdits(result, [{ type: "audio", clipId: "music", fadeInFrames: 50 }]).audio[0],
    ).toMatchObject({
      fadeIn: { startFrame: 10, endFrame: 60 },
      fadeOut: { startFrame: 54, endFrame: 60 },
    });
    for (const fade of [{ fadeInFrames: 51 }, { fadeOutFrames: 51 }]) {
      expect(() => applyMotionEdits(result, [{ type: "audio", clipId: "music", ...fade }])).toThrow(
        /exceed/,
      );
    }
    expect(
      applyMotionEdits(result, [{ type: "audio", clipId: "music", fadeInFrames: 0 }]).audio[0],
    ).not.toHaveProperty("fadeIn");
    expect(() =>
      applyMotionEdits({ ...timeline, captions: [cue] }, [{ type: "remove", clipId: "a" }]),
    ).toThrow(/captions/);
  });
  const voice = {
    ...audio,
    lane: "voice" as const,
    id: "v",
    startFrame: 30,
    outFrame: 80,
    fadeIn: { startFrame: 10, endFrame: 35 },
  };
  const layer = { id: "layer", startFrame: 40, endFrame: 60, grade: {} };
  it("moves retained spans without changing source coordinates or the music beat", () => {
    const linked = { ...cue, sourceId: "v", startMs: 500, endMs: 1500 };
    const result = applyMotionEdits(
      {
        ...timeline,
        sourceAudioDetached: true,
        audio: [voice, { ...voice, lane: "source", id: "s" }, audio],
        captions: [linked, { id: "ripple-1", text: "line", startMs: 1500, endMs: 1800 }],
        adjustments: [layer],
      },
      [{ type: "move", clipId: "b", toIndex: 0 }],
    );
    for (const lane of ["voice", "source"]) {
      const pieces = result.audio.filter((c) => c.lane === lane);
      expect(pieces).toMatchObject([
        { startFrame: 80, inFrame: 10, outFrame: 30, fadeIn: voice.fadeIn },
        { startFrame: 0, inFrame: 30, outFrame: 80, fadeIn: voice.fadeIn },
      ]);
      if (lane === "voice") expect(pieces[1]?.captionSourceId).toBe("v");
    }
    expect(result.audio.at(-1)).toEqual(audio);
    expect(result.captions).toMatchObject([
      linked,
      { startMs: 3167, endMs: 3333 },
      { startMs: 0, endMs: 133 },
    ]);
    expect(result.adjustments).toMatchObject([
      { startFrame: 90, endFrame: 100 },
      { startFrame: 0, endFrame: 10 },
    ]);
    const items = [...result.video, ...result.audio, ...result.captions!, ...result.adjustments!];
    expect(new Set(items.map((c) => c.id)).size).toBe(items.length);
  });
  it("trims from nonzero source frames and crops music at the new end", () => {
    const result = applyMotionEdits({ ...timeline, audio: [voice, audio], adjustments: [layer] }, [
      { type: "trim", clipId: "a", inFrame: 45, outFrame: 55 },
      { type: "remove", clipId: "b" },
    ]);
    expect(result.audio).toMatchObject([
      { id: "v", startFrame: 0, inFrame: 15, outFrame: 25 },
      { id: "music", startFrame: 3, inFrame: 10, outFrame: 17 },
    ]);
    expect(result.adjustments).toEqual([{ ...layer, startFrame: 5, endFrame: 10 }]);
  });
  it("rejects split animated layers and imported audio overflow", () => {
    const move = [{ type: "move", clipId: "b", toIndex: 0 }] as const;
    expect(() =>
      applyMotionEdits(
        {
          ...timeline,
          adjustments: [{ ...layer, grade: { keyframes: { contrast: [{ frame: 0, value: 1 }] } } }],
        },
        move,
      ),
    ).toThrow(/keyframed/);
    expect(() =>
      applyMotionEdits(
        { ...timeline, audio: Array.from({ length: 13 }, (_, i) => ({ ...voice, id: String(i) })) },
        move,
      ),
    ).toThrow(/limit/);
  });
  it("enforces limits after splitting captions, detached audio and adjustments", () => {
    const move = [{ type: "move", clipId: "b", toIndex: 0 }] as const;
    const captions = Array.from({ length: 251 }, (_, i) => ({
      id: "c" + i,
      text: "cue",
      startMs: 1500,
      endMs: 1800,
    }));
    const adjustments = Array.from({ length: 17 }, (_, i) => ({ ...layer, id: "l" + i }));
    const audio = Array.from({ length: 97 }, (_, i) => ({
      ...voice,
      lane: "source" as const,
      id: "s" + i,
    }));
    expect(() => applyMotionEdits({ ...timeline, captions }, move)).toThrow(/caption limit/);
    expect(() => applyMotionEdits({ ...timeline, adjustments }, move)).toThrow(/adjustment limit/);
    expect(() => applyMotionEdits({ ...timeline, audio, sourceAudioDetached: true }, move)).toThrow(
      /audio clip limit/,
    );
    const atLimit = applyMotionEdits(
      {
        ...timeline,
        captions: captions.slice(1),
        adjustments: adjustments.slice(1),
        audio: audio.slice(1),
        sourceAudioDetached: true,
      },
      move,
    );
    expect(atLimit.captions).toHaveLength(500);
    expect(atLimit.audio).toHaveLength(192);
    expect(atLimit.adjustments).toHaveLength(32);
  });
  it("drops a removed voice and its cues while retaining absolute captions on the next shot", () => {
    const result = applyMotionEdits(
      {
        ...timeline,
        audio: [{ ...voice, outFrame: 30 }],
        captions: [
          { ...cue, sourceId: "v" },
          { id: "next", text: "next", startMs: 1667, endMs: 3333 },
        ],
      },
      [{ type: "remove", clipId: "a" }],
    );
    expect(result.audio).toEqual([]);
    expect(result.captions).toEqual([{ id: "next", text: "next", startMs: 0, endMs: 1667 }]);
  });
  it("captures the hue range before adding or clearing a hue", () => {
    for (const [grade, hue, expected] of [
      [{}, 0.5, "local"],
      [{ "red.hue": 0.5 }, 0, "legacy"],
    ] as const) {
      const result = applyMotionEdits({ ...timeline, video: [{ ...clip, grade }] }, [
        { type: "grade", clipId: "a", grade: { "red.hue": hue } },
      ]);
      expect(result.video[0]?.grade).toEqual({ "red.hue": hue, hueRange: expected });
    }
  });
  it("rejects edits to disabled groups while allowing independent parameters", () => {
    const grade = { enabled: { hsl: false, detail: false } };
    const source = { ...timeline, video: [{ ...clip, grade }] };
    for (const patch of [{ "red.hue": 0.2 }, { grain: 0.5, tint: 0.1 }]) {
      expect(() =>
        applyMotionEdits(source, [{ type: "grade", clipId: "a", grade: patch }]),
      ).toThrow(/disabled/);
    }
    expect(
      applyMotionEdits(source, [{ type: "grade", clipId: "a", grade: { tint: 0.1 } }]).video[0]
        ?.grade,
    ).toEqual({ ...grade, tint: 0.1 });
  });
  it("protects animated values while merging independent grade parameters", () => {
    const grade = { keyframes: { contrast: [{ frame: 0, value: 1 }] }, enabled: { basic: true } };
    const source = { ...timeline, video: [{ ...clip, grade }] };
    expect(
      applyMotionEdits(source, [{ type: "grade", clipId: "a", grade: { tint: 0.3 } }]).video[0]
        ?.grade,
    ).toEqual({ ...grade, tint: 0.3 });
    expect(() =>
      applyMotionEdits(source, [{ type: "grade", clipId: "a", grade: { contrast: 2 } }]),
    ).toThrow(/keyframed/);
    expect(() =>
      applyMotionEdits(source, [{ type: "split", clipId: "a", atFrame: 30, newClipId: "c" }]),
    ).toThrow(/keyframed/);
  });
  it("rejects invalid batches and ambiguous or invalid cuts", () => {
    const valid = Schema.is(MotionEditOperations);
    expect(valid([])).toBe(false);
    expect(valid(Array.from({ length: 65 }, () => ({ type: "remove", clipId: "a" })))).toBe(false);
    expect(() =>
      applyMotionEdits({ ...timeline, video: [clip, clip] }, [{ type: "remove", clipId: "a" }]),
    ).toThrow(/exactly one/);
    expect(() =>
      applyMotionEdits(timeline, [{ type: "split", clipId: "a", atFrame: 60, newClipId: "c" }]),
    ).toThrow(/inside/);
    expect(() =>
      applyMotionEdits(timeline, [
        { type: "remove", clipId: "a" },
        { type: "remove", clipId: "b" },
      ]),
    ).toThrow(/last/);
    expect(timeline.video).toHaveLength(2);
  });
});
