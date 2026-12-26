import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { MewqColorMatch } from "./MewqColorMatch";
import { analyzeColors } from "./motionColorMatch";
import { placeTimelineClips } from "./motionTimeline";
import "../../index.css";

import { url } from "./motionQuickClip.fixture";
const shots = placeTimelineClips([
  { id: "a", sceneId: "s", inFrame: 0, outFrame: 15 },
  { id: "b", sceneId: "s", inFrame: 15, outFrame: 30 },
]);
it("keeps the anchor intact and applies a correction only after review", async () => {
  const apply = vi.fn();
  await using screen = await render(
    <div className="w-64">
      <MewqColorMatch
        shots={shots}
        layers={[]}
        disabled={false}
        urlFor={() => url}
        onApply={apply}
      />
    </div>,
  );
  await screen.getByText("Quick color match").click();
  await screen.getByRole("button", { name: "Match first clip" }).click();
  const button = screen.getByRole("button", { name: /Apply color tracks/ });
  await expect.element(button).toBeVisible();
  expect(apply).not.toHaveBeenCalled();
  await button.click();
  expect(apply).toHaveBeenCalledWith([
    expect.objectContaining({
      startFrame: 15,
      endFrame: 30,
      grade: expect.objectContaining({ brightness: expect.any(Number) }),
    }),
  ]);
  expect(apply.mock.calls[0]![0][0].grade.brightness).toBeGreaterThan(0);
});
it("balances the midpoints independently and uses a local image as a reference", async () => {
  const inputs = shots.map((shot) => ({ ...shot, url }));
  const signal = new AbortController().signal;
  const balanced = await analyzeColors(inputs, [], "auto", signal);
  expect(balanced[0]!.grade.brightness).toBeLessThan(0);
  expect(balanced[1]!.grade.brightness).toBeGreaterThan(0);
  const image = await (await fetch(balanced[1]!.before)).blob();
  const matched = await analyzeColors(
    inputs,
    [],
    new File([image], "gray.jpg", { type: image.type }),
    signal,
  );
  expect(matched[0]!.grade.brightness).toBeLessThan(0);
  expect(Math.abs(matched[1]!.grade.brightness!)).toBeLessThan(0.03);
});
