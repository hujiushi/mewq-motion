import { describe, expect, it } from "vite-plus/test";

import { parseMotionManifest, sceneRevisionPrompt } from "./motionManifest";

describe("motion project preview", () => {
  it("prepares a revision for the selected published clip with the exact duration and prompt", () => {
    const current = ".mewq-motion/renders/ending-42.mp4";
    const manifest = parseMotionManifest(
      JSON.stringify({
        title: "Finished",
        source: "published",
        scenes: [
          {
            id: "ending",
            title: "Ending",
            seconds: 4,
            rendered: true,
            relativePath: current,
            thumbnailPath: ".mewq-motion/renders/ending-42.jpg",
          },
        ],
      }),
    );
    const scene = manifest?.scenes[0];
    expect(scene?.thumbnailPath).toBe(".mewq-motion/renders/ending-42.jpg");
    const prompt = sceneRevisionPrompt(scene!, true, 2.4, "Fade out on the harbor");
    expect(prompt).toContain("mewq_motion_replace");
    expect(prompt).toContain(current);
    expect(prompt).toContain('"ending"');
    expect(prompt).toContain("2.4 seconds");
    expect(prompt).toContain("Fade out on the harbor");
  });
  it("opens only current render artifacts and does not offer an unrendered scene", () => {
    const manifest = parseMotionManifest(
      JSON.stringify({
        title: "Silk Road",
        scenes: [
          {
            id: "depart",
            title: "Depart",
            seconds: 4,
            focusX: 65,
            rendered: true,
            relativePath: ".mewq-motion/renders/depart-42.mp4",
          },
          {
            id: "cross",
            title: "Cross",
            seconds: 5,
            rendered: false,
            relativePath: ".mewq-motion/renders/cross-old.mp4",
          },
        ],
        outputPath: ".mewq-motion/renders/final-42.mp4",
      }),
    );

    expect(manifest?.scenes.map((scene) => scene.relativePath)).toEqual([
      ".mewq-motion/renders/depart-42.mp4",
      null,
    ]);
    expect(manifest?.outputPath).toBe(".mewq-motion/renders/final-42.mp4");
    expect(manifest?.scenes.map((scene) => scene.focusX)).toEqual([65, 50]);
  });

  it("rejects malformed manifests and refuses forged preview paths", () => {
    expect(parseMotionManifest("{")).toBeNull();
    expect(
      parseMotionManifest(
        JSON.stringify({
          title: "Invalid scene",
          scenes: [{ id: "bad", title: "Bad", seconds: -1, rendered: true }],
        }),
      ),
    ).toBeNull();
    const manifest = parseMotionManifest(
      JSON.stringify({
        title: "Unsafe paths",
        scenes: [
          {
            id: "bad",
            title: "Bad",
            seconds: 1,
            rendered: true,
            relativePath: ".mewq-motion/renders/../../unrelated.mp4",
          },
        ],
        outputPath: "C:/Users/file.mp4",
      }),
    );
    expect(manifest?.scenes[0]?.relativePath).toBeNull();
    expect(manifest?.outputPath).toBeNull();
  });
});
