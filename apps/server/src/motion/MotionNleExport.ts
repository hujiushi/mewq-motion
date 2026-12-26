// @effect-diagnostics nodeBuiltinImport:off -- NLE delivery bundle export writes local project files (Jianying draft, Premiere FCP7 XML, SRT, MP4, cover).
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  MOTION_FPS,
  validMotionExportTitle,
  type MotionNleExportFormat,
  type MotionNleExportResult,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export interface MotionNleCue {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

export interface MotionNleSceneMarker {
  readonly id: string;
  readonly title: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
}

export interface MotionNleProjectInput {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fps?: number;
  readonly durationSeconds: number;
  readonly videoFileName: string;
  readonly videoFilePath: string;
  readonly coverFileName?: string;
  readonly scenes: readonly MotionNleSceneMarker[];
  readonly captions: readonly MotionNleCue[];
}

function pad(value: number, size = 2): string {
  return String(Math.max(0, Math.floor(value))).padStart(size, "0");
}

export function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

export function buildMotionSrt(cues: readonly MotionNleCue[]): string {
  const ordered = [...cues]
    .filter((cue) => cue.text.trim().length > 0 && cue.endMs > cue.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  return (
    ordered
      .map(
        (cue, index) =>
          `${index + 1}\n${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}\n${cue.text.trim()}\n`,
      )
      .join("\n") + (ordered.length > 0 ? "\n" : "")
  );
}

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

function toFileUrl(absPath: string): string {
  const normalized = absPath.replaceAll("\\", "/");
  const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://localhost${encodeURI(prefixed)}`;
}

/**
 * Generates an Adobe Premiere Pro / DaVinci Resolve compatible FCP7 XML (xmeml v4) sequence
 * containing the master video, audio, and scene chapter markers.
 */
export function buildPremiereXml(input: MotionNleProjectInput): string {
  const fps = input.fps ?? MOTION_FPS;
  const totalFrames = Math.max(1, Math.round(input.durationSeconds * fps));
  const fileUrl = toFileUrl(input.videoFilePath);
  const markers = input.scenes
    .map((scene) => {
      const inFrame = Math.max(0, Math.round(scene.startSeconds * fps));
      const outFrame = Math.max(inFrame + 1, Math.round(scene.endSeconds * fps));
      return `      <marker>
        <name>${escapeXml(scene.title)}</name>
        <comment>${escapeXml(scene.id)}</comment>
        <in>${inFrame}</in>
        <out>${outFrame}</out>
      </marker>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="mewq-sequence-1">
    <name>${escapeXml(input.title)}</name>
    <duration>${totalFrames}</duration>
    <rate>
      <timebase>${fps}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <timecode>
      <rate>
        <timebase>${fps}</timebase>
        <ntsc>FALSE</ntsc>
      </rate>
      <string>00:00:00:00</string>
      <frame>0</frame>
      <displayformat>NDF</displayformat>
    </timecode>
${markers}
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <width>${input.width}</width>
            <height>${input.height}</height>
            <pixelaspectratio>square</pixelaspectratio>
          </samplecharacteristics>
        </format>
        <track>
          <clipitem id="clipitem-video-1">
            <name>${escapeXml(input.videoFileName)}</name>
            <duration>${totalFrames}</duration>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <start>0</start>
            <end>${totalFrames}</end>
            <in>0</in>
            <out>${totalFrames}</out>
            <file id="file-master-1">
              <name>${escapeXml(input.videoFileName)}</name>
              <pathurl>${escapeXml(fileUrl)}</pathurl>
              <rate>
                <timebase>${fps}</timebase>
                <ntsc>FALSE</ntsc>
              </rate>
              <duration>${totalFrames}</duration>
              <media>
                <video>
                  <samplecharacteristics>
                    <width>${input.width}</width>
                    <height>${input.height}</height>
                  </samplecharacteristics>
                </video>
                <audio>
                  <samplecharacteristics>
                    <depth>16</depth>
                    <samplerate>48000</samplerate>
                  </samplecharacteristics>
                  <channelcount>2</channelcount>
                </audio>
              </media>
            </file>
          </clipitem>
        </track>
      </video>
      <audio>
        <track>
          <clipitem id="clipitem-audio-1">
            <name>${escapeXml(input.videoFileName)}</name>
            <duration>${totalFrames}</duration>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <start>0</start>
            <end>${totalFrames}</end>
            <in>0</in>
            <out>${totalFrames}</out>
            <file id="file-master-1" />
          </clipitem>
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
`;
}

function deterministicUuid(seed: string): string {
  const hex = NodeCrypto.createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`.toUpperCase();
}

/**
 * Generates Jianying Pro / CapCut compatible draft_content.json and draft_meta_info.json
 * with microsecond-accurate video and subtitle tracks.
 */
export function buildJianyingDraft(input: MotionNleProjectInput): {
  readonly draftContent: Record<string, unknown>;
  readonly draftMetaInfo: Record<string, unknown>;
} {
  const fps = input.fps ?? MOTION_FPS;
  const durationUs = Math.max(100_000, Math.round(input.durationSeconds * 1_000_000));
  const draftId = deterministicUuid(`draft:${input.title}:${input.videoFileName}`);
  const videoMatId = deterministicUuid(`video:${input.videoFilePath}`);
  const videoTrackId = deterministicUuid(`track:video:${draftId}`);
  const textTrackId = deterministicUuid(`track:text:${draftId}`);
  const nowUs = DateTime.toEpochMillis(DateTime.nowUnsafe()) * 1000;

  const textMaterials: Array<Record<string, unknown>> = [];
  const textSegments: Array<Record<string, unknown>> = [];

  for (const [index, cue] of input.captions.entries()) {
    const cleanText = cue.text.trim();
    if (!cleanText || cue.endMs <= cue.startMs) continue;
    const startUs = Math.round(cue.startMs * 1000);
    const durUs = Math.max(100_000, Math.round((cue.endMs - cue.startMs) * 1000));
    const matId = deterministicUuid(`text-mat:${draftId}:${index}:${cue.id}`);
    const segId = deterministicUuid(`text-seg:${draftId}:${index}:${cue.id}`);
    textMaterials.push({
      id: matId,
      type: "subtitle",
      content: JSON.stringify({
        text: cleanText,
        styles: [
          {
            fill: { content: { solid: { color: [1, 1, 1] } } },
            range: [0, cleanText.length],
            size: 7.5,
          },
        ],
      }),
      font_size: 7.5,
      alignment: 1,
    });
    textSegments.push({
      id: segId,
      material_id: matId,
      target_timerange: { start: startUs, duration: durUs },
      source_timerange: { start: 0, duration: durUs },
      clip: { transform: { x: 0, y: -0.78 }, scale: { x: 1, y: 1 }, alpha: 1, rotation: 0 },
      visible: true,
    });
  }

  const draftContent = {
    id: draftId,
    version: 360000,
    fps,
    duration: durationUs,
    canvas_config: {
      width: input.width,
      height: input.height,
      ratio: input.width >= input.height ? "16:9" : "9:16",
    },
    materials: {
      videos: [
        {
          id: videoMatId,
          type: "video",
          material_name: input.videoFileName,
          path: input.videoFilePath,
          width: input.width,
          height: input.height,
          duration: durationUs,
          has_audio: true,
        },
      ],
      audios: [],
      texts: textMaterials,
    },
    tracks: [
      {
        id: videoTrackId,
        type: "video",
        attribute: 0,
        segments: [
          {
            id: deterministicUuid(`video-seg:${draftId}`),
            material_id: videoMatId,
            target_timerange: { start: 0, duration: durationUs },
            source_timerange: { start: 0, duration: durationUs },
            volume: 1,
            speed: 1,
            visible: true,
          },
        ],
      },
      ...(textSegments.length > 0
        ? [
            {
              id: textTrackId,
              type: "text",
              attribute: 0,
              segments: textSegments,
            },
          ]
        : []),
    ],
  };

  const draftMetaInfo = {
    draft_id: draftId,
    draft_name: input.title,
    draft_fold_path: NodePath.dirname(input.videoFilePath),
    draft_cover: input.coverFileName ?? "",
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_duration: durationUs,
    draft_materials: [
      {
        type: 0,
        value: [
          {
            id: videoMatId,
            file_Path: input.videoFilePath,
            extra_info: input.videoFileName,
            width: input.width,
            height: input.height,
            duration: durationUs,
          },
        ],
      },
    ],
  };

  return { draftContent, draftMetaInfo };
}

export async function exportMotionNleBundle(input: {
  readonly projectRoot: string;
  readonly exportsParentDir: string;
  readonly format: MotionNleExportFormat;
  readonly title: string;
  readonly videoSourcePath: string;
  readonly coverSourcePath?: string;
  readonly width: number;
  readonly height: number;
  readonly durationSeconds: number;
  readonly scenes: readonly MotionNleSceneMarker[];
  readonly captions: readonly MotionNleCue[];
}): Promise<MotionNleExportResult> {
  const safeTitle = validMotionExportTitle(input.title) ?? "mewq-video";
  const folderName = `${safeTitle}-${input.format}-bundle-${DateTime.toEpochMillis(DateTime.nowUnsafe()).toString(36)}`;
  const bundleDir = NodePath.join(input.exportsParentDir, folderName);
  await NodeFSP.mkdir(bundleDir, { recursive: true });

  const files: string[] = [];
  const videoFileName = `${safeTitle}.mp4`;
  const bundledVideoPath = NodePath.join(bundleDir, videoFileName);
  await NodeFSP.copyFile(input.videoSourcePath, bundledVideoPath);
  files.push(videoFileName);

  let coverFileName: string | undefined;
  if (input.coverSourcePath) {
    const ext = NodePath.extname(input.coverSourcePath).toLowerCase() || ".png";
    coverFileName = `cover${ext}`;
    await NodeFSP.copyFile(input.coverSourcePath, NodePath.join(bundleDir, coverFileName));
    files.push(coverFileName);
  }

  const srtContent = buildMotionSrt(input.captions);
  if (srtContent.length > 0) {
    await NodeFSP.writeFile(NodePath.join(bundleDir, "subtitles.srt"), srtContent, "utf8");
    files.push("subtitles.srt");
  }

  const nleInput: MotionNleProjectInput = {
    title: safeTitle,
    width: input.width,
    height: input.height,
    durationSeconds: input.durationSeconds,
    videoFileName,
    videoFilePath: bundledVideoPath,
    ...(coverFileName ? { coverFileName } : {}),
    scenes: input.scenes,
    captions: input.captions,
  };

  if (input.format === "premiere" || input.format === "all") {
    const xml = buildPremiereXml(nleInput);
    await NodeFSP.writeFile(NodePath.join(bundleDir, "premiere.xml"), xml, "utf8");
    files.push("premiere.xml");
  }

  if (input.format === "jianying" || input.format === "all") {
    const jyDir = NodePath.join(bundleDir, "jianying-draft");
    await NodeFSP.mkdir(jyDir, { recursive: true });
    const { draftContent, draftMetaInfo } = buildJianyingDraft(nleInput);
    await Promise.all([
      NodeFSP.writeFile(
        NodePath.join(jyDir, "draft_content.json"),
        `${JSON.stringify(draftContent, null, 2)}\n`,
        "utf8",
      ),
      NodeFSP.writeFile(
        NodePath.join(jyDir, "draft_meta_info.json"),
        `${JSON.stringify(draftMetaInfo, null, 2)}\n`,
        "utf8",
      ),
    ]);
    files.push("jianying-draft/draft_content.json", "jianying-draft/draft_meta_info.json");
  }

  const readme = [
    `# ${safeTitle} - MewQ Motion Delivery Bundle (${input.format})`,
    "",
    "Files included:",
    ...files.map((name) => `- ${name}`),
    "",
    "How to import:",
    "- 剪映 / CapCut: Copy the `jianying-draft/` folder into your Jianying Drafts directory and restart Jianying.",
    "- Adobe Premiere Pro / DaVinci Resolve: File → Import → select `premiere.xml` (and optionally `subtitles.srt`).",
    "",
  ].join("\n");
  await NodeFSP.writeFile(NodePath.join(bundleDir, "README.txt"), readme, "utf8");
  files.push("README.txt");

  const realRoot = await NodeFSP.realpath(input.projectRoot);
  const realBundle = await NodeFSP.realpath(bundleDir);
  const rel = NodePath.relative(realRoot, realBundle).split(NodePath.sep).join("/");
  return {
    format: input.format,
    directory: realBundle,
    relativeDirectory: rel.startsWith("..") ? realBundle : rel,
    files,
  };
}
