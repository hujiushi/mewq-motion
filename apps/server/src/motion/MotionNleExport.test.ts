// @effect-diagnostics nodeBuiltinImport:off -- Tests verify NLE export files written to a disposable local directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  buildJianyingDraft,
  buildMotionSrt,
  buildPremiereXml,
  exportMotionNleBundle,
  formatSrtTimestamp,
} from "./MotionNleExport.ts";

describe("Motion NLE delivery export (Jianying / Premiere Pro / SRT)", () => {
  it("formats accurate SRT timecodes and builds valid Premiere FCP7 XML and Jianying draft JSON", () => {
    expect(formatSrtTimestamp(0)).toBe("00:00:00,000");
    expect(formatSrtTimestamp(65_432)).toBe("00:01:05,432");

    const cues = [
      { id: "c1", startMs: 0, endMs: 2500, text: "第一幕开场字幕" },
      { id: "c2", startMs: 2500, endMs: 5250, text: "第二幕转折字幕" },
    ];
    const srt = buildMotionSrt(cues);
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:02,500\n第一幕开场字幕");
    expect(srt).toContain("2\n00:00:02,500 --> 00:00:05,250\n第二幕转折字幕");

    const input = {
      title: "孙立人·仁安羌大捷",
      width: 1920,
      height: 1080,
      durationSeconds: 6,
      videoFileName: "video.mp4",
      videoFilePath: "D:/exports/video.mp4",
      coverFileName: "cover.png",
      scenes: [
        { id: "opening", title: "仁安羌大捷", startSeconds: 0, endSeconds: 3 },
        { id: "climax", title: "强渡宾河", startSeconds: 3, endSeconds: 6 },
      ],
      captions: cues,
    };

    const xml = buildPremiereXml(input);
    expect(xml).toContain('<xmeml version="4">');
    expect(xml).toContain("<width>1920</width>");
    expect(xml).toContain("<height>1080</height>");
    expect(xml).toContain("<duration>180</duration>");
    expect(xml).toContain("<name>仁安羌大捷</name>");
    expect(xml).toContain("<in>90</in>");
    expect(xml).toContain("<out>180</out>");

    const { draftContent, draftMetaInfo } = buildJianyingDraft(input);
    expect(draftContent).toMatchObject({
      fps: 30,
      duration: 6_000_000,
      canvas_config: { width: 1920, height: 1080, ratio: "16:9" },
    });
    const tracks = draftContent.tracks as Array<{ type: string; segments: unknown[] }>;
    expect(tracks.map((t) => t.type)).toEqual(["video", "text"]);
    expect(tracks[1]?.segments).toHaveLength(2);
    expect(draftMetaInfo).toMatchObject({
      draft_name: "孙立人·仁安羌大捷",
      draft_cover: "cover.png",
      tm_duration: 6_000_000,
    });
  });

  it("writes a self-contained delivery bundle folder containing MP4, cover, SRT, Jianying draft, and Premiere XML", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-nle-bundle-"),
    );
    const srcVideo = NodePath.join(dir.path, "master.mp4");
    const srcCover = NodePath.join(dir.path, "cover.png");
    const exportsDir = NodePath.join(dir.path, "exports");
    await Promise.all([
      NodeFSP.writeFile(srcVideo, Buffer.from("fake-mp4-bytes")),
      NodeFSP.writeFile(srcCover, Buffer.from("fake-png-bytes")),
      NodeFSP.mkdir(exportsDir, { recursive: true }),
    ]);

    const result = await exportMotionNleBundle({
      projectRoot: dir.path,
      exportsParentDir: exportsDir,
      format: "all",
      title: "霍去病·封狼居胥",
      videoSourcePath: srcVideo,
      coverSourcePath: srcCover,
      width: 1080,
      height: 1920,
      durationSeconds: 4,
      scenes: [{ id: "intro", title: "封狼居胥", startSeconds: 0, endSeconds: 4 }],
      captions: [{ id: "c1", startMs: 0, endMs: 4000, text: "元狩四年出塞北伐" }],
    });

    expect(result.format).toBe("all");
    expect(result.files).toEqual(
      expect.arrayContaining([
        "霍去病·封狼居胥.mp4",
        "cover.png",
        "subtitles.srt",
        "premiere.xml",
        "jianying-draft/draft_content.json",
        "jianying-draft/draft_meta_info.json",
        "README.txt",
      ]),
    );
    for (const rel of result.files) {
      const stat = await NodeFSP.stat(NodePath.join(result.directory, rel));
      expect(stat.size).toBeGreaterThan(0);
    }
  });
});
