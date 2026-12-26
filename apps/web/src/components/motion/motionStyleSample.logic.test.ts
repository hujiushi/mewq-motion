import { afterEach, expect, it, vi } from "vite-plus/test";
import { shot } from "./motionReference";
import { sampleReferenceStyle } from "./motionStyleSample";

afterEach(() => {
  vi.unstubAllGlobals();
});

const signal = new AbortController().signal;
const header = (width: number) =>
  "data:image/jpeg;base64," +
  btoa(
    String.fromCharCode(
      255,
      216,
      255,
      192,
      0,
      11,
      8,
      0,
      90,
      width >> 8,
      width & 255,
      1,
      1,
      17,
      0,
      255,
      217,
    ),
  );

it("uses selected valid durations and ignores outliers, neutral colors and invalid notes", async () => {
  const rows = [
    { ...shot(0, 10, "#ffcc00"), selected: false },
    shot(-1, 10, "#ffcc00"),
    shot(3, 3, "#ffcc00"),
    shot(3, Infinity, "#ffcc00"),
    shot(10, 11, "#ffffff"),
    shot(11, 12, "seen #22DD99"),
    shot(12, 100, "#ffcc00ff"),
  ];
  expect(await sampleReferenceStyle(rows, signal)).toMatchObject({
    accent: "#22dd99",
    pace: "fast",
  });
  expect((await sampleReferenceStyle([shot(0, 6)], signal)).pace).toBe("calm");
  expect((await sampleReferenceStyle([], signal)).pace).toBe("steady");
});

it("rejects remote, oversized and malformed previews before decode and lifts dark accents", async () => {
  const decode = vi.fn().mockRejectedValue(new Error());
  vi.stubGlobal("createImageBitmap", decode);
  const rows = [
    "https://example.org/a.jpg",
    header(4096),
    header(160) + "A".repeat(65536),
    header(160) + "!",
    header(160),
  ].map((thumbnail) => ({ ...shot(0, 3, "#000099"), thumbnail }));
  const result = await sampleReferenceStyle(rows, signal);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(result.accent).toMatch(/^#[\da-f]{6}$/);
  expect(parseInt(result.accent.slice(1, 3), 16)).toBeGreaterThan(120);
  expect(result.background).toBe("#090915");
});

it("prefers vivid pixels over black bars and notes and closes every sampled bitmap", async () => {
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", async () => ({ close }));
  const ctx = {
    drawImage: vi.fn(),
    getImageData: () => ({
      data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 255, 192, 0, 255]),
    }),
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  const rows = Array.from({ length: 12 }, () => ({
    ...shot(0, 3, "#00ffff"),
    thumbnail: header(160),
  }));
  expect((await sampleReferenceStyle(rows, signal)).accent).toBe("#ffc000");
  expect(close).toHaveBeenCalledTimes(6);
});

it("releases a bitmap when cancelled during decode", async () => {
  const controller = new AbortController();
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", async () => {
    controller.abort();
    return { close };
  });
  await expect(
    sampleReferenceStyle([{ ...shot(0, 1), thumbnail: header(160) }], controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(close).toHaveBeenCalledOnce();
});
