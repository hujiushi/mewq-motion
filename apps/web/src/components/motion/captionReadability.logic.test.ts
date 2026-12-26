import { expect, it } from "vite-plus/test";
import { captionReadability } from "./captionReadability.logic";

it.each([
  ["Hi", 799, "brief"],
  ["Hi", 800, null],
  ["一二三四五\n12345 67890", 1000, null],
  ["一二三四五\n12345 67890!", 1000, "dense"],
  ["a".repeat(21), 1000, "dense"],
] as const)("checks %s over %i ms", (text, endMs, hint) => {
  const rows = captionReadability([{ id: "a", text, startMs: 0, endMs }]);
  expect(rows.get("a")?.hint).toBe(hint);
});

it("locates the first hard-to-read occurrence of a split subtitle", () => {
  const cue = { id: "a", text: "Hello" };
  const rows = captionReadability([
    { ...cue, startMs: 0, endMs: 1500 },
    { ...cue, startMs: 2000, endMs: 2300 },
    { ...cue, startMs: 4000, endMs: 4200 },
  ]);
  expect(rows.get("a")).toEqual({ startMs: 2000, hint: "brief" });
});
