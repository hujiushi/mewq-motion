import type { MotionAudioClip } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import "../../index.css";
import { MewqTimeline } from "./MewqTimeline";
import { placeTimelineClips } from "./motionTimeline";

it("reveals waveform detail on zoom and moves beats with a trimmed soundtrack", async () => {
  const audio: MotionAudioClip = {
    id: "soundtrack",
    lane: "music",
    path: ".mewq-motion/renders/audio-000000000000000000000000.m4a",
    label: "Pulses",
    frames: 900,
    peaks: [0.3, 0.6, 0.2],
    startFrame: 45,
    inFrame: 30,
    outFrame: 300,
    volume: 1,
  };
  const signal = {
    path: audio.path,
    peaks: btoa(
      Array.from({ length: 900 }, (_, frame) => String.fromCharCode(1 + (frame % 255))).join(""),
    ),
    hits: [0.5, 2.033, 5, 12],
    soft: [3],
  };
  const onSeek = vi.fn();
  const timeline = (clip: MotionAudioClip) => (
    <MewqTimeline
      placed={[]}
      scenes={new Map()}
      urls={new Map()}
      audio={[clip]}
      audioAnalysis={new Map([[clip.path, signal]])}
      sourceVolume={1}
      selected={new Set()}
      adjustments={[]}
      frame={0}
      total={900}
      canSplit={false}
      canImportAudio={false}
      onSeek={onSeek}
      onScrubStart={vi.fn()}
      onSelectVideo={vi.fn()}
      onSelectAudio={vi.fn()}
      onMarquee={vi.fn()}
      onSelectAdjustment={vi.fn()}
      onEditAdjustment={vi.fn()}
      onMoveAudio={vi.fn()}
      onReorder={vi.fn()}
      onSplit={vi.fn()}
      onImport={vi.fn()}
    />
  );
  await using screen = await render(timeline(audio));
  const ruler = screen.container.querySelector<HTMLElement>("[data-motion-ruler]")!;
  const scroll = screen.container.querySelector<HTMLElement>("[data-motion-timeline-scroll]")!;
  const waveform = () => screen.container.querySelector("[data-motion-waveform]")!;
  const heights = () => waveform().getAttribute("d")!.split("M").length;
  const beats = () =>
    Array.from(screen.container.querySelectorAll("[data-motion-beat-frame]"), (mark) =>
      Number(mark.getAttribute("data-motion-beat-frame")),
    );
  const coarse = heights();
  const initialStep = Number(waveform().getAttribute("data-motion-waveform"));
  expect(beats()).toEqual([75.99, 105, 165]);
  await act(() =>
    scroll.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: scroll.getBoundingClientRect().left + 5,
        deltaY: -330,
      }),
    ),
  );
  expect(Number(waveform().getAttribute("data-motion-waveform"))).toBeLessThan(initialStep);
  expect(heights()).toBeGreaterThan(coarse);
  await screen.rerender(timeline({ ...audio, startFrame: 65, inFrame: 60 }));
  expect(beats()).toEqual([65.99, 95, 155]);
  const bounds = ruler.getBoundingClientRect();
  using _capture = vi.spyOn(ruler, "setPointerCapture").mockImplementation(() => {});
  const seek = async () =>
    act(() =>
      ruler.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: bounds.left + (66.5 * bounds.width) / 945,
        }),
      ),
    );
  await seek();
  expect(onSeek).not.toHaveBeenLastCalledWith(66);
  await screen.getByRole("button", { name: "Snap to strong beats" }).click();
  await seek();
  expect(onSeek).toHaveBeenLastCalledWith(66);
});

it("marks the video cutoff and keeps the excluded tracks selectable until video is restored", async () => {
  const source: MotionAudioClip = {
    id: "original-audio",
    lane: "source",
    label: "Opening",
    path: ".mewq-motion/renders/opening.mp4",
    frames: 270,
    peaks: [0.3, 0.6, 0.2],
    startFrame: 0,
    inFrame: 0,
    outFrame: 270,
    volume: 0.5,
  };
  const onSelectAudio = vi.fn();
  const onSelectAdjustment = vi.fn();
  const timeline = (total: number) => (
    <MewqTimeline
      placed={placeTimelineClips([
        {
          id: "opening",
          sceneId: "opening",
          inFrame: 0,
          outFrame: total,
          media: { path: source.path, startFrame: 0, frames: source.frames, title: "Opening" },
        },
      ])}
      scenes={new Map()}
      urls={new Map()}
      audio={[source]}
      sourceVolume={1}
      selected={new Set()}
      adjustments={[{ id: "grade", startFrame: 210, endFrame: 260, grade: {} }]}
      frame={0}
      total={total}
      canSplit={false}
      canImportAudio={false}
      onSeek={vi.fn()}
      onScrubStart={vi.fn()}
      onSelectVideo={vi.fn()}
      onSelectAudio={onSelectAudio}
      onMarquee={vi.fn()}
      onSelectAdjustment={onSelectAdjustment}
      onEditAdjustment={vi.fn()}
      onMoveAudio={vi.fn()}
      onReorder={vi.fn()}
      onSplit={vi.fn()}
      onImport={vi.fn()}
    />
  );

  await using screen = await render(timeline(180));
  const sourceButton = screen.getByRole("button", { name: "Select clip audio for Opening" });
  const sourceBounds = () => sourceButton.element().getBoundingClientRect();
  const excludedTracks = () =>
    screen.container.querySelector('[data-motion-export-hatching="tracks"]');

  await expect.element(screen.getByText("Export duration 00:06.000")).toBeVisible();
  await expect.element(screen.getByText("Outside export range")).toBeVisible();
  const video = screen.getByRole("button", { name: "Opening", exact: true }).element();
  const excluded = excludedTracks()!;
  const cut = excluded.getBoundingClientRect().left;
  expect(getComputedStyle(excluded).backgroundImage).toContain("repeating-linear-gradient");
  expect(Math.abs(cut - video.getBoundingClientRect().right)).toBeLessThan(3);
  const original = sourceBounds();
  expect(original.right).toBeGreaterThan(cut);
  await sourceButton.click({ position: { x: (cut + original.right) / 2 - original.left, y: 10 } });
  expect(onSelectAudio).toHaveBeenCalledWith(source, "single");
  await screen.getByRole("button", { name: "Custom color", exact: true }).click();
  expect(onSelectAdjustment).toHaveBeenCalledWith("grade", "single");

  await screen.rerender(timeline(270));
  await expect.element(screen.getByText("Export duration 00:09.000")).toBeVisible();
  expect(excludedTracks()).toBeNull();
  expect(sourceBounds().width).toBe(original.width);
});
