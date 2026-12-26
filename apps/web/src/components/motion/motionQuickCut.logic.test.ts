import { expect, it } from "vite-plus/test";
import { quickCutPlan, quickOutputSize } from "./motionQuickCut";
it("distributes cuts across every source without exceeding the available footage", () => {
  const clips = [{ duration: 21 }, { duration: 9 }];
  const plan = quickCutPlan(clips, 15, 2);
  expect(plan.reduce((n, p) => n + p.duration, 0)).toBeCloseTo(15);
  for (const { clip, start, duration } of plan) {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start + duration).toBeLessThanOrEqual(clip.duration);
  }
  expect(plan.length).toBeGreaterThan(quickCutPlan(clips, 15, 7).length);
  expect(plan.at(-1)?.clip).toBe(clips[1]);
  expect(quickCutPlan(clips, 60, 2).map((part) => part.duration)).toEqual([21, 9]);
  expect(quickCutPlan(clips, 0, 4).reduce((n, p) => n + p.duration, 0)).toBeCloseTo(8);
  expect(quickOutputSize({ width: 1080, height: 1920 }, 1280)).toEqual({
    width: 720,
    height: 1280,
  });
});
