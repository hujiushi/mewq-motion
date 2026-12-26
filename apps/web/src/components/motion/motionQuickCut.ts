import type { MotionGrade } from "@t3tools/contracts";
import { packMotionGradeStack, sampleMotionGrade } from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";

import { randomUUID } from "../../lib/utils";

export interface QuickClip {
  id: string;
  file: File;
  thumbnail: string;
  width: number;
  height: number;
  duration: number;
}

export function quickCutPlan<T extends { duration: number }>(
  clips: readonly T[],
  target: number,
  pace: number,
) {
  const total = clips.reduce((sum, clip) => sum + clip.duration, 0);
  const budget = Math.min(total, target || clips.length * pace);
  const ratio = total ? budget / total : 0;
  return clips.flatMap((clip) => {
    const kept = clip.duration * ratio;
    const count = ratio === 1 ? 1 : Math.max(1, Math.round(kept / pace));
    const duration = kept / count;
    return Array.from({ length: count }, (_, index) => ({
      clip,
      start: Math.max(0, (clip.duration * (index + 0.5)) / count - duration / 2),
      duration,
    }));
  });
}

export function quickOutputSize(
  { width, height }: Pick<QuickClip, "width" | "height">,
  resolution: number,
) {
  const scale = resolution / Math.max(width, height);
  return {
    width: Math.max(2, Math.round((width * scale) / 2) * 2),
    height: Math.max(2, Math.round((height * scale) / 2) * 2),
  };
}

function waitForMedia(media: HTMLMediaElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
    timeout.throwIfAborted();
    const listeners = new AbortController();
    const done = () => {
      listeners.abort();
      resolve();
    };
    const fail = () => {
      listeners.abort();
      reject(new Error("Unable to decode local media"));
    };
    const options = { signal: listeners.signal };
    media.addEventListener(event, done, options);
    media.addEventListener("error", fail, options);
    timeout.addEventListener("abort", fail, options);
  });
}

function release(media: HTMLMediaElement) {
  media.pause();
  URL.revokeObjectURL(media.src);
  media.removeAttribute("src");
  media.load();
}

export async function readQuickClip(file: File, signal: AbortSignal): Promise<QuickClip> {
  const video = document.createElement("video");
  video.muted = true;
  try {
    video.src = URL.createObjectURL(file);
    await waitForMedia(video, "loadeddata", signal);
    const { videoWidth: width, videoHeight: height, duration } = video;
    if (!width || !height || !Number.isFinite(duration) || duration <= 0)
      throw new Error("Invalid duration");
    if (duration > 0.2) {
      video.currentTime = duration / 2;
      await waitForMedia(video, "seeked", signal);
    }
    const thumbnail = Object.assign(
      document.createElement("canvas"),
      quickOutputSize({ width, height }, 720),
    );
    thumbnail.getContext("2d")!.drawImage(video, 0, 0, thumbnail.width, thumbnail.height);
    return {
      id: randomUUID(),
      file,
      width,
      height,
      duration,
      thumbnail: thumbnail.toDataURL("image/jpeg", 0.85),
    };
  } finally {
    release(video);
  }
}

export function quickFormat() {
  return typeof MediaRecorder === "undefined"
    ? undefined
    : [
        "video/mp4;codecs=avc1.42E028,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm",
      ].find((type) => MediaRecorder.isTypeSupported(type));
}

type Segment = { clip: QuickClip; start: number; duration: number };

export async function renderQuickCut(
  plan: Segment[],
  grade: MotionGrade | null,
  music: File | null,
  resolution: number,
  signal: AbortSignal,
  progress: (value: number) => void,
  onPaused: (paused: boolean) => void,
) {
  signal.throwIfAborted();
  const format = quickFormat();
  const first = plan[0];
  if (!format || !first) throw new Error("Encoding unavailable");
  const size = quickOutputSize(first.clip, resolution);
  const canvas = Object.assign(document.createElement("canvas"), size);
  const context = canvas.getContext("2d")!;
  const graded = document.createElement("canvas");
  const renderer = grade ? createMotionGradeRenderer(graded) : null;
  const stack = grade ? packMotionGradeStack([sampleMotionGrade(grade, 0)]) : [];
  const total = plan.reduce((sum, part) => sum + part.duration, 0);
  const audio = new AudioContext();
  const destination = audio.createMediaStreamDestination();
  const stream = canvas.captureStream(30);
  const song = new Audio();
  const video = document.createElement("video");
  video.playsInline = true;
  let elapsed = 0;
  let recorder: MediaRecorder | undefined;
  const localAbort = new AbortController();
  const stop = AbortSignal.any([signal, localAbort.signal]);
  try {
    const cancelled = new Promise<never>((_, reject) => {
      stop.addEventListener("abort", () => reject(stop.reason), { once: true });
    });
    await Promise.race([audio.resume(), cancelled]);
    for (const track of destination.stream.getTracks()) stream.addTrack(track);
    audio.createMediaElementSource(video).connect(destination);
    if (music) {
      const mix = audio.createGain();
      mix.gain.value = 0.24;
      audio.createMediaElementSource(song).connect(mix).connect(destination);
      song.loop = true;
      song.src = URL.createObjectURL(music);
      await waitForMedia(song, "canplay", stop);
    }
    const capture = new MediaRecorder(stream, {
      mimeType: format,
      videoBitsPerSecond: resolution >= 1920 ? 10000000 : 5000000,
    });
    recorder = capture;
    const chunks: Blob[] = [];
    capture.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    capture.onerror = () => localAbort.abort();
    const finished = new Promise<void>((resolve) => {
      capture.onstop = () => resolve();
    });
    let previous: QuickClip | undefined;
    for (const { clip, start, duration } of plan) {
      stop.throwIfAborted();
      if (previous !== clip) {
        if (previous) release(video);
        previous = clip;
        video.src = URL.createObjectURL(clip.file);
        await waitForMedia(video, "loadeddata", stop);
      }
      if (video.currentTime !== start) {
        video.currentTime = start;
        await waitForMedia(video, "seeked", stop);
      }
      const scale = Math.min(size.width / clip.width, size.height / clip.height);
      const w = clip.width * scale,
        h = clip.height * scale;
      const draw = () => {
        context.fillStyle = "black";
        context.fillRect(0, 0, size.width, size.height);
        if (renderer)
          renderer.draw(
            video,
            Math.round(w),
            Math.round(h),
            stack,
            Math.floor(30 * (elapsed + video.currentTime - start)),
            true,
          );
        context.drawImage(
          renderer ? graded : video,
          (size.width - w) / 2,
          (size.height - h) / 2,
          w,
          h,
        );
      };
      draw();
      stop.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        let id = 0;
        let playing = false;
        let generation = 0;
        const finish = (failed: boolean) => {
          generation++;
          document.removeEventListener("visibilitychange", syncPlayback);
          cancelAnimationFrame(id);
          stop.removeEventListener("abort", fail);
          video.onerror = null;
          video.onended = null;
          if (failed) reject(new Error("Playback interrupted"));
          else resolve();
        };
        const fail = () => finish(true);
        video.onerror = fail;
        video.onended = () => finish(false);
        stop.addEventListener("abort", fail, { once: true });
        let last = -1;
        function tick() {
          if (document.hidden) {
            syncPlayback();
            return;
          }
          const played = video.currentTime - start;
          if (played >= duration || video.ended) {
            finish(false);
            return;
          }
          const frame = Math.floor(played * 30);
          if (frame !== last) {
            last = frame;
            try {
              draw();
            } catch {
              fail();
              return;
            }
            progress(Math.floor((100 * (elapsed + played)) / total));
          }
          id = requestAnimationFrame(tick);
        }
        function syncPlayback() {
          onPaused(document.hidden);
          if (playing === !document.hidden) return;
          playing = !document.hidden;
          const attempt = ++generation;
          try {
            if (!playing) {
              cancelAnimationFrame(id);
              video.pause();
              song.pause();
              if (capture.state === "recording") capture.pause();
              return;
            }
            if (capture.state === "inactive") capture.start(1000);
            else capture.resume();
            // Hiding the tab can reject an outstanding play() after a later resume.
            void Promise.all([video.play(), music ? song.play() : undefined]).then(
              () => {
                if (attempt === generation) tick();
              },
              () => {
                if (attempt === generation) fail();
              },
            );
          } catch {
            fail();
          }
        }
        document.addEventListener("visibilitychange", syncPlayback);
        syncPlayback();
      });
      video.pause();
      song.pause();
      capture.pause();
      elapsed += duration;
    }
    capture.stop();
    await Promise.race([finished, cancelled]);
    stop.throwIfAborted();
    if (!chunks.length) throw new Error("Empty recording");
    return new Blob(chunks, { type: format });
  } finally {
    localAbort.abort();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    release(video);
    release(song);
    renderer?.dispose();
    stream.getTracks().forEach((track) => track.stop());
    await audio.close();
  }
}
