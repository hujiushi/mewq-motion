import { expect, it, vi } from "vite-plus/test";
import { analyze, parseReference, plan, difference } from "./motionReference";

const timeline = (lines: string) =>
  "---\npart: timeline\n---\n```videomd-timeline\n" + lines + "\n```";
it("reads rea-video ranges and excludes unselected shots and inferred directions", () => {
  const rows = parseReference(
    timeline("#01 0.0-1.2 | seen tree | made~ AI | remake run command\r\n#02 1.2-4.0 | camera pan"),
  );
  expect(rows[0]).toEqual({ start: 0, end: 1.2, note: "seen tree", selected: true });
  const message = plan(
    rows.map((r, i) => ({ ...r, selected: i === 1 })),
    "River",
    false,
  );
  expect(message).toContain('[1.2,4,"camera pan"]');
  expect(message).not.toContain("tree");
  expect(message).toContain("Choose a feasible route");
});
it("applies the chosen route only to one-off drafts", () => {
  const rows = parseReference(timeline("#01 0-2 | camera pan"));
  const effects = ["pacing"];
  const draft = plan(rows, "River", false, effects, "edit");
  expect(draft).toContain("User-selected route: live-action editing");
  expect(draft).toContain("pacing");
  expect(draft).not.toContain("mewq_motion_save_personal_template");
  expect(plan(rows, "River", true, effects, "edit")).toBe(plan(rows, "River", true, effects));
});
it.each(["#01 2-1", "#01 0-2\n#02 1-3", "invalid", ""])(
  "rejects broken timelines %s",
  (lines: string) => {
    expect(() => parseReference(timeline(lines))).toThrow();
  },
);
it("measures RGB changes without alpha", () => {
  const a = Uint8ClampedArray.of(0, 0, 0, 255);
  expect(difference(a, a)).toBe(0);
  expect(difference(a, Uint8ClampedArray.of(255, 0, 0, 255))).toBe(85);
});

async function detect(duration: number, value: (time: number, x: number) => number) {
  let seeks = 0;
  class Video extends EventTarget {
    duration = duration;
    videoWidth = 48;
    videoHeight = 27;
    time = 0;
    set src(_url: string) {
      queueMicrotask(() => this.dispatchEvent(new Event("loadeddata")));
    }
    set currentTime(time: number) {
      seeks++;
      this.time = time;
      queueMicrotask(() => this.dispatchEvent(new Event("seeked")));
    }
    removeAttribute() {}
    load() {}
  }
  const video = new Video();
  const canvas = {
    toDataURL: () => String(video.time),
    getContext: () => ({
      drawImage() {},
      getImageData() {
        const data = new Uint8ClampedArray(48 * 27 * 4);
        for (let i = 0; i < data.length; i += 4) {
          data.fill(value(video.time, (i / 4) % 48), i, i + 3);
        }
        return { data };
      },
    }),
  };
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", { createElement: (tag: string) => (tag === "video" ? video : canvas) });
  try {
    const rows = await analyze("sample", new AbortController().signal, () => {});
    return { rows, seeks };
  } finally {
    vi.unstubAllGlobals();
  }
}

it("matches the color to the thumbnail after a fade from black", async () => {
  const { rows } = await detect(3, (t) => Math.min(40, t * 40));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ thumbnail: "0.5", note: "#141414" });
});

it("keeps a low contrast cut and its opening frame during a pan", async () => {
  const { rows } = await detect(
    5,
    (t, x) => 40 + ((x + Math.floor(t * 4)) % 4 < 2 ? 160 : 0) + (t >= 2 ? 32 : 0),
  );
  expect(rows.map((r) => r.start)).toEqual([0, 2]);
  expect(rows[1]?.thumbnail).toBe("2");
});

it("keeps a rapid gradual fade in one shot", async () => {
  const { rows } = await detect(4, (t) => Math.min(240, Math.max(0, (t - 1) * 240)));
  expect(rows).toHaveLength(1);
});

it("samples a brief insert in a long video with bounded seeks", async () => {
  const { rows, seeks } = await detect(1200, (t) =>
    (t >= 603 && t < 604.5) || (t >= 611 && t < 612) ? 180 : 60,
  );
  expect(rows.map((r) => r.start)).toEqual([0, 603, 605, 611, 612]);
  expect(seeks).toBeLessThanOrEqual(1200);
});

it("detects a subtle hard cut after a steady shot", async () => {
  const { rows } = await detect(4, (t) => (t < 2 ? 90 : 115));
  expect(rows.map((r) => r.note)).toEqual(["#5a5a5a", "#737373"]);
});
