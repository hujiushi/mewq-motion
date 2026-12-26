import { describe, expect, it } from "@effect/vitest";

import { buildMotionEffectsGraph } from "./MotionEffectsGraph.ts";

describe("motion effects filter graph", () => {
  const clip = {
    input: "input1",
    output: "v0",
    clipStartFrame: 30,
    frameCount: 20,
    width: 1920,
    height: 1080,
    lutPrefix: "grade-0",
  };

  it("scopes adjustment LUTs to the overlapping clip-local frames", () => {
    const result = buildMotionEffectsGraph({
      ...clip,
      adjustments: [{ id: "a", startFrame: 35, endFrame: 44, grade: { temperature: 0.2 } }],
    });

    expect(result.luts).toHaveLength(1);
    expect(result.filters.join(";")).toContain("enable='between(n,5,13)'");
    expect(result.luts[0]?.contents).toContain("LUT_3D_SIZE 17");
    expect(buildMotionEffectsGraph(clip)).toEqual({ filters: ["[input1]null[v0]"], luts: [] });
  });
});
