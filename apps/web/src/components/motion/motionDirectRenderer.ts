import {
  StreamTarget,
  type StreamTargetChunk,
  CanvasSink,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import { createSciencePainter } from "./motionDirectScience";
import { createMusicPainter } from "./motionDirectMusic";
import { createTitles } from "./motionDirectTitles";
import { localInput, prepareSound, soundtrack } from "./motionDirectSound";
import {
  directFps,
  mediaWindow,
  musicFramesAtCuts,
  referenceFramesAtCuts,
  soundAt,
  type DirectVideo,
} from "./motionDirectPlan";

export type RenderStage = "encoder" | "music" | "footage" | "render";

async function* mediaFrames(
  file: File,
  frames: number,
  use: number,
  uses: number,
  size: { width: number; height: number },
  signal: AbortSignal,
) {
  if (file.type.startsWith("image/")) {
    const bitmap = await createImageBitmap(file);
    try {
      for (let i = 0; i < frames; i++) yield bitmap;
    } finally {
      bitmap.close();
    }
    return;
  }
  using input = localInput(file);
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) throw new Error("Unreadable video");
  const begin = await track.getFirstTimestamp();
  const duration = (await track.computeDuration()) - begin;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Empty video");
  const { start, speed } = mediaWindow(duration, frames / directFps, use, uses);
  const times = Array.from({ length: frames }, (_, i) => begin + start + (i * speed) / directFps);
  const sink = new CanvasSink(track, { ...size, fit: "cover", poolSize: 2 });
  for await (const sample of sink.canvasesAtTimestamps(times)) {
    signal.throwIfAborted();
    if (!sample) throw new Error("Missing video frame");
    yield sample.canvas;
  }
}

async function paintFrames(
  ctx: CanvasRenderingContext2D,
  spec: DirectVideo,
  cuts: number[],
  sound: Awaited<ReturnType<typeof prepareSound>>,
  video: CanvasSource,
  signal: AbortSignal,
  progress: (percent: number) => void,
  stage: (name: RenderStage, file?: string) => void,
) {
  const { width, height } = ctx.canvas;
  const total = cuts[cuts.length - 1]!;
  const science =
    spec.style === "moon" || spec.style === "wave"
      ? createSciencePainter(ctx, spec.style, spec.look)
      : null;
  const music = spec.style === "drive" || spec.style === "pulse";
  const paintMusic =
    (spec.style === "drive" || spec.style === "pulse") && !spec.media.length
      ? createMusicPainter(ctx, spec.style, spec.look)
      : null;
  const titles =
    spec.style !== "cut" || spec.title || spec.lines.length ? createTitles(ctx, spec) : null;
  let lastPercent = 0;
  let poster = "";
  const draw = async (
    frame: number,
    part: number,
    picture?: ImageBitmap | HTMLCanvasElement | OffscreenCanvas,
  ) => {
    signal.throwIfAborted();
    const time = frame / directFps;
    const fraction = frame / total;
    ctx.save();
    const audio = soundAt(sound.map, time % sound.durationSeconds);
    if (picture) {
      const zoom =
        (picture instanceof ImageBitmap ? 0.07 * part : 0) + (music ? audio.hit * 0.035 : 0);
      const scale = Math.max(width / picture.width, height / picture.height) * (1 + zoom);
      const w = picture.width * scale,
        h = picture.height * scale;
      ctx.fillStyle = "#050711";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
      if (music || spec.look) {
        const edge = ctx.createLinearGradient(0, 0, width, 0);
        const tint = spec.look?.accent ?? (spec.style === "drive" ? "#ff4771" : "#2fd9ff");
        edge.addColorStop(0, tint);
        edge.addColorStop(0.22, tint + "00");
        edge.addColorStop(0.78, tint + "00");
        edge.addColorStop(1, tint);
        ctx.globalAlpha = 0.05 + 0.13 * audio.hit;
        ctx.fillStyle = edge;
        ctx.fillRect(0, 0, width, height);
        if (spec.look) {
          ctx.fillStyle = spec.look.background;
          ctx.globalAlpha = 0.09;
          ctx.fillRect(0, 0, width, height);
        }
      }
    } else if (science) science(fraction, time);
    else if (paintMusic) paintMusic(time, fraction, audio);
    else throw new Error("Missing replacement media");
    ctx.restore();
    if (titles) {
      ctx.save();
      titles(time, fraction, audio.level);
      ctx.restore();
    }
    if (frame === 0) poster = ctx.canvas.toDataURL("image/jpeg", 0.82);
    await video.add(time, 1 / directFps);
    const percent = Math.floor((99 * (frame + 1)) / total);
    if (percent !== lastPercent) {
      progress(percent);
      lastPercent = percent;
    }
  };
  if (!spec.media.length) {
    for (let frame = 0; frame < total; frame++) await draw(frame, 0);
  } else {
    for (let i = 0; i < cuts.length - 1; i++) {
      const from = cuts[i]!;
      const frames = cuts[i + 1]! - from;
      const index = i % spec.media.length;
      const file = spec.media[index]!;
      const uses = Math.ceil((cuts.length - 1 - index) / spec.media.length);
      const sequence = mediaFrames(
        file,
        frames,
        Math.floor(i / spec.media.length),
        uses,
        { width, height },
        signal,
      );
      let offset = 0;
      stage("footage", file.name);
      for await (const picture of sequence) {
        stage("render");
        await draw(from + offset, offset / frames, picture);
        offset++;
        stage("footage", file.name);
      }
      if (offset !== frames) throw new Error("Incomplete video");
    }
  }
  video.close();
  return poster;
}

export function movieTarget() {
  const chunkSize = 2 ** 20;
  const parts: Blob[] = [];
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write({ data, position }) {
        // StreamTarget aligns chunks, but muxers can seek back to patch container headers.
        const index = Math.floor(position / chunkSize);
        const offset = position % chunkSize;
        const previous = parts[index] ?? new Blob();
        parts[index] = new Blob([
          previous.slice(0, offset),
          new Uint8Array(Math.max(0, offset - previous.size)),
          data,
          previous.slice(offset + data.length),
        ]);
      },
    }),
    { chunked: true, chunkSize },
  );
  return {
    target,
    finish(type: string) {
      if (!parts.length) throw new Error("No output");
      for (let i = 0; i < parts.length - 1; i++) {
        if (parts[i]?.size !== chunkSize) throw new Error("Incomplete output");
      }
      return new Blob(parts, { type });
    },
  };
}

export async function renderDirectVideo(
  spec: DirectVideo,
  signal: AbortSignal,
  progress: (percent: number) => void,
  stage: (name: RenderStage, file?: string) => void,
) {
  signal.throwIfAborted();
  stage("music");
  const song = await soundtrack(spec, signal);
  using input = localInput(song.file);
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error("No soundtrack");
  const codec = await track.getCodec();
  const size = spec.portrait ? { width: 720, height: 1280 } : { width: 1280, height: 720 };
  const encoding = { ...size, bitrate: 4_500_000, frameRate: directFps };
  stage("encoder");
  const audioConfig = { numberOfChannels: 2, sampleRate: 48000, bitrate: 160000 };
  const mp4 =
    (await canEncodeVideo("avc", encoding)) &&
    (codec === "aac" || codec === "mp3" || (await canEncodeAudio("aac", audioConfig)));
  if (
    !mp4 &&
    !((await canEncodeVideo("vp9", encoding)) && (await canEncodeAudio("opus", audioConfig)))
  )
    throw new Error("WebCodecs unavailable");
  stage("music");
  const sound = await prepareSound(track, song, mp4, signal);
  const cuts =
    spec.style === "cut" && spec.shots?.length
      ? referenceFramesAtCuts(spec.shots ?? [])
      : musicFramesAtCuts(
          {
            hits: [...sound.map.hits],
            soft: [...sound.map.soft],
            durationSeconds: sound.durationSeconds,
          },
          spec.media.length,
          spec.look?.pace,
        );
  if (cuts.length < 2 || (spec.style === "cut" && !spec.media.length))
    throw new Error("Invalid timeline");
  const duration = cuts[cuts.length - 1]! / directFps;
  const canvas = Object.assign(document.createElement("canvas"), size);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Missing canvas");
  const movie = movieTarget();
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
    target: movie.target,
  });
  const video = new CanvasSource(canvas, {
    codec: mp4 ? "avc" : "vp9",
    bitrate: encoding.bitrate,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(video, { frameRate: directFps });
  output.addAudioTrack(sound.source);
  signal.throwIfAborted();
  stage("encoder");

  const abort = new AbortController();
  const stop = AbortSignal.any([signal, abort.signal]);
  try {
    await output.start();
    stop.throwIfAborted();
    stage("render");
    const [, poster] = await Promise.all([
      sound.write(duration, stop),
      paintFrames(context, spec, cuts, sound, video, stop, progress, stage),
    ]);
    stop.throwIfAborted();
    await output.finalize();
    stop.throwIfAborted();
    return { blob: movie.finish(output.format.mimeType), poster };
  } finally {
    abort.abort();
    canvas.width = canvas.height = 0;
    if (output.state === "started") await output.cancel();
  }
}
