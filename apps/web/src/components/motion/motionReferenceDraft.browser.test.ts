import { randomUUID } from "../../lib/utils";
import { expect, it } from "vite-plus/test";
import {
  readReferenceDraft,
  saveReferenceDraft,
  type ReferenceDraft,
} from "./motionReferenceDraft";

it("restores separate reference drafts from IndexedDB, including media and shot edits", async () => {
  const key = randomUUID();
  const other = randomUUID();
  const original: ReferenceDraft = {
    source: new File(["film"], "source.mp4", { type: "video/mp4" }),
    files: [new File(["track"], "sound.wav", { type: "audio/wav" })],
    attachSource: false,
    rows: [{ start: 0, end: 3, selected: true, note: "first", thumbnail: "image" }],
    effects: ["pacing"],
    subject: "city",
  };
  await saveReferenceDraft(key, original);
  await saveReferenceDraft(other, { ...original, subject: "fog" });
  const restored = await readReferenceDraft(key);
  expect(restored?.source).not.toBe(original.source);
  expect(restored?.source.name).toBe("source.mp4");
  expect(await restored?.source.text()).toBe("film");
  expect(await restored?.files[0]?.text()).toBe("track");
  expect(restored?.rows).toEqual(original.rows);
  expect(restored?.effects).toEqual(["pacing"]);
  expect(restored?.subject).toBe("city");
  const first = saveReferenceDraft(key, { ...original, subject: "first edit" }, original);
  const latest = { ...original, subject: "last edit", rows: [] };
  expect(saveReferenceDraft(key, latest)).toBe(first);
  expect(await readReferenceDraft(key)).toBe(latest);
  await first;
  expect(await readReferenceDraft(key)).toMatchObject({ subject: "last edit", rows: [] });
  const edited = { ...original, subject: "forest", attachSource: true };
  await saveReferenceDraft(key, edited, latest);
  expect(await readReferenceDraft(key)).toMatchObject({ subject: "forest", attachSource: true });
  await Promise.all([saveReferenceDraft(key, original), saveReferenceDraft(key, undefined)]);
  expect(await readReferenceDraft(key)).toBeUndefined();
  expect((await readReferenceDraft(other))?.subject).toBe("fog");
  await saveReferenceDraft(other, undefined);
});
