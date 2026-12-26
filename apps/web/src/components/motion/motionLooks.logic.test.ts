import { expect, it } from "vite-plus/test";
import {
  chooseLook,
  referenceForRun,
  decodeLooks,
  lookPrompt,
  parseLookReply,
  selectedDurations,
  shotsFromLook,
  type MotionLook,
  type SavedLook,
} from "./motionLooks";
import { analysisSnapshot, plan, shot } from "./motionReference";

const look: MotionLook = {
  name: "Luminous orbit",
  family: "science",
  typeface: "serif",
  accent: "#87eafF",
  background: "#071326",
  pace: "calm",
  entrance: "fade",
  description: "Waves of blue light on a dark field.",
};
const saved: SavedLook = {
  ...look,
  id: "a5cca11c-1137-4dcd-af42-2d046cf61b1c",
  durations: [1.5, 3],
  portrait: true,
  standalone: false,
};
function reply(data: unknown) {
  return "A luminous lesson.\n\n\x60\x60\x60mewq-style\n" + JSON.stringify(data) + "\n\x60\x60\x60";
}
it("requests a reusable look with the original remake and accepts only an explicit final block", () => {
  const request = plan([shot(0, 1)], "Planets", false);
  expect(request).toContain("mewq-style");
  expect(request).toContain("Skip the block");
  expect(parseLookReply(reply({ ...look, path: "secret.mp4", code: "not executable" }))).toEqual({
    look,
    text: "A luminous lesson.",
  });
  expect(parseLookReply(reply({ ...look, accent: "red;url(bad)" }))).toBeNull();
  expect(parseLookReply(reply({ ...look, family: "arbitrary" }))).toBeNull();
  expect(parseLookReply(reply(look) + "\nunfinished text")).toBeNull();
  expect(parseLookReply(reply(look).slice(0, -1))).toBeNull();
  expect(parseLookReply(reply({ ...look, name: "A".repeat(37) }))).toBeNull();
  expect(parseLookReply("ordinary answer")).toBeNull();
});
it("only reuses selected lengths without the old subject, notes, or media", () => {
  const rows = [
    { ...shot(0, 1.5, "old"), thumbnail: "private" },
    { ...shot(1.5, 2), selected: false },
    shot(2, 5),
  ];
  expect(selectedDurations(rows)).toEqual(saved.durations);
  expect(shotsFromLook(saved)).toEqual([shot(0, 1.5), shot(1.5, 4.5)]);
  expect(selectedDurations([shot(0, 301)])).toEqual([]);
  const data = decodeLooks(JSON.stringify([{ ...saved, rows }, saved, { ...saved, id: "broken" }]));
  expect(data).toEqual([saved]);
  expect(decodeLooks(JSON.stringify([{ ...saved, durations: [-1] }]))).toEqual([]);
  expect(decodeLooks("{")).toEqual([]);
  expect(lookPrompt(saved)).not.toContain("durations");
  expect(lookPrompt(saved)).toContain(saved.accent);
});
it("auto-selects within a family, keeps standalone styles independent and respects a manual choice", () => {
  const latest = { ...saved, id: "recent", name: "霓虹星球", description: "紫色月亮" };
  const independent = { ...saved, id: "own", standalone: true };
  const third = { ...saved, id: "third", name: "Forest", description: "Trees" };
  const options = [independent, latest, saved, third];
  expect(chooseLook(options, "science", "auto", "Forest")).toBe(third);
  expect(chooseLook(options, "science", "auto", "Volcano")).toBeUndefined();
  const favorite = { ...saved, favorite: true };
  expect(chooseLook([...options, favorite], "science", "auto", "waves")).toBe(favorite);
  expect(chooseLook([...options, favorite], "science", "auto", "Forest")).toBe(third);
  expect(chooseLook(options, "music", "auto")).toBeUndefined();
  expect(chooseLook(options, "science", "auto", "Ocean waves")).toBe(saved);
  expect(chooseLook(options, "science", "auto", "月亮")).toBe(latest);
  expect(chooseLook(options, "science", "auto", "")).toBe(latest);
  expect(chooseLook(options, "science", "own")).toBe(independent);
  expect(chooseLook(options, "science", "original")).toBeUndefined();
  expect(chooseLook([independent], "science", "auto")).toBeUndefined();
});

it("uses only the selected timing and orientation of the responding run", () => {
  const rows = [shot(0, 1, "private"), { ...shot(1, 2), selected: false }];
  const text = analysisSnapshot(rows, false);
  const messages = [
    { item: { type: "user_message", runId: "first", text } },
    { item: { type: "user_message", runId: "second", text: analysisSnapshot([shot(0, 3)], true) } },
  ];
  expect(text).not.toContain("private");
  expect(referenceForRun(messages, "first")).toEqual({ portrait: false, durations: [1] });
  expect(referenceForRun(messages, "missing")).toBeUndefined();
  expect(referenceForRun([...messages, ...messages], "first")).toBeUndefined();
  expect(referenceForRun(messages, null)).toBeUndefined();
});
