import { type MotionCaption } from "@t3tools/contracts";
import { placeMotionCaptions } from "@t3tools/shared/motionCaptions";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { MewqCaptionsInspector } from "./MewqCaptionsInspector";

it("keeps imported subtitles editable when the cut ends before the cue", async () => {
  const seek = vi.fn();
  function Inspector() {
    const [captions, setCaptions] = useState<readonly MotionCaption[]>([]);
    const [selected, select] = useState<string | null>(null);
    return (
      <MewqCaptionsInspector
        open
        onOpenChange={() => {}}
        captions={captions}
        placed={placeMotionCaptions(captions, [], 30)}
        audio={[]}
        selectedAudio={undefined}
        selectedCue={selected}
        onSelectCue={select}
        frame={0}
        total={30}
        title="Subtitle test"
        disabled={false}
        onSeek={seek}
        onChange={(apply) => {
          const next = apply(captions);
          if (next === captions) return false;
          setCaptions(next);
          return true;
        }}
        onGenerate={async () => []}
      />
    );
  }
  await using screen = await render(<Inspector />);
  const input = document.querySelector<HTMLInputElement>('input[accept*=".srt"]')!;
  await userEvent.upload(
    input,
    new File(["1\n00:00:00,400 --> 00:00:01,800\n赤壁\n"], "sample.srt"),
  );
  const text = screen.getByRole("textbox", { name: "Subtitle text" });
  seek.mockClear();
  await screen.getByText("Too brief").click();
  expect(seek).toHaveBeenCalledWith(12);
  await expect.element(text).toHaveValue("赤壁");
  await text.fill("赤壁江面");
  await screen.getByRole("button", { name: "Save subtitle" }).click();
  await expect.element(screen.getByRole("button", { name: /赤壁江面/ })).toBeVisible();
  await expect.element(screen.getByRole("spinbutton", { name: "End (seconds)" })).toHaveValue(1.8);
});

it("cancels transcription when the user leaves a cut and ignores a late response", async () => {
  const response = Promise.withResolvers<readonly MotionCaption[]>();
  const generate = vi.fn((_action, _signal: AbortSignal) => response.promise);
  const changed = vi.fn(() => true);
  await using screen = await render(
    <MewqCaptionsInspector
      open
      onOpenChange={() => {}}
      captions={[]}
      placed={[]}
      audio={[
        {
          id: "voice",
          label: "Narration.wav",
          lane: "voice",
          frames: 60,
          peaks: [],
          path: ".mewq-motion/renders/audio-123456789012345678901234.m4a",
          inFrame: 0,
          outFrame: 60,
          startFrame: 0,
          volume: 1,
        },
      ]}
      selectedAudio="voice"
      selectedCue={null}
      onSelectCue={() => {}}
      frame={0}
      total={60}
      title="Subtitle test"
      disabled={false}
      onSeek={() => {}}
      onChange={changed}
      onGenerate={generate}
    />,
  );
  await screen.getByRole("button", { name: "Generate subtitles" }).click();
  const signal = generate.mock.calls[0]?.[1];
  expect(signal?.aborted).toBe(false);
  await screen.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    response.resolve([
      { id: "late", startMs: 0, endMs: 800, text: "迟到的字幕", sourceId: "voice" },
    ]);
    await response.promise;
  });
  expect(changed).not.toHaveBeenCalled();
});
