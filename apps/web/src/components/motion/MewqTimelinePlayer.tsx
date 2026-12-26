import {
  MOTION_FPS,
  type MotionAdjustment,
  type MotionAudioClip,
  type MotionCaptionStyle,
} from "@t3tools/contracts";
import { motionCaptionColors, type PlacedMotionCaption } from "@t3tools/shared/motionCaptions";
import {
  motionGradeStackAtFrame,
  motionHslBandForPixel,
  packMotionGradeStack,
  sampleMotionTransform,
  type MotionHslBand,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import { T, useGT } from "gt-react";
import {
  ActivityIcon,
  MaximizeIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type RefObject } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";

import { Button } from "../ui/button";
import { MewqGradeScopes } from "./MewqGradeScopes";
import { measureMotionGrade, type MotionGradeSignal } from "./motionGradeScopes";
import type { MotionScene } from "./motionManifest";
import { motionClock, quantizeMotionSeek, type PlacedTimelineClip } from "./motionTimeline";

export function motionTime(frame: number, precise = false) {
  const seconds = Math.floor(frame / MOTION_FPS);
  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return precise ? `${time}:${String(frame % MOTION_FPS).padStart(2, "0")}` : time;
}

interface PlayerProps {
  readonly located: (PlacedTimelineClip & { sourceFrame: number }) | undefined;
  readonly scene: MotionScene | undefined;
  readonly proxyPath?: string | null;
  readonly adjustments?: readonly MotionAdjustment[];
  readonly portrait?: boolean;
  readonly urls: ReadonlyMap<string, string | null>;
  readonly audio: readonly MotionAudioClip[];
  readonly captions?: readonly PlacedMotionCaption[];
  readonly captionStyle?: MotionCaptionStyle | undefined;
  readonly frame: number;
  readonly total: number;
  readonly seekId: number;
  readonly playing: boolean;
  readonly volume: number;
  readonly sourceVolume: number;
  readonly sourceAudioDetached?: boolean;
  readonly comparingOriginal?: boolean;
  readonly pickingColor?: boolean;
  readonly onSampleGradeBand?: (band: MotionHslBand) => void;
  readonly proxyHasGrade?: boolean;
  readonly colorScopes?:
    | {
        readonly open: boolean;
        readonly onOpenChange: (open: boolean) => void;
      }
    | undefined;
  readonly onGradeRendererFailure?: () => void;
  readonly muted: boolean;
  readonly onSeek: (frame: number) => void;
  readonly onFrame: (frame: number) => void;
  readonly onPlaying: (playing: boolean) => void;
  readonly onVolume: (volume: number) => void;
  readonly onMuted: () => void;
}

export function MewqTimelinePlayer(props: PlayerProps) {
  const gt = useGT();
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const colorRenderer = useRef<ReturnType<typeof createMotionGradeRenderer> | null>(null);
  const [shaderReady, setShaderReady] = useState(false);
  const scopesId = useId();
  const scopesEnabled = props.colorScopes?.open ?? false;
  const [scopeSample, setScopeSample] = useState<{
    src: string | null | undefined;
    signal: MotionGradeSignal | "unavailable";
  }>();
  const scopeContext = useRef<CanvasRenderingContext2D | null>(null);
  const previousScope = useRef<{ src: string | null | undefined; time: number } | null>(null);
  const audioNodes = useRef(new Map<string, HTMLAudioElement>());
  const proxy = props.proxyPath ? props.urls.get(props.proxyPath) : null;
  const path = props.located?.clip.media?.path ?? props.scene?.relativePath;
  const src = proxy ?? (path ? props.urls.get(path) : null);
  const [metadata, setMetadata] = useState<{ src: string; portrait: boolean } | null>(null);
  const portrait = metadata && metadata.src === src ? metadata.portrait : props.portrait;
  const captionTime = (props.frame * 1000) / MOTION_FPS;
  const captions =
    props.captions?.filter(({ startMs, endMs }) => captionTime >= startMs && captionTime < endMs) ??
    [];
  const pictureRatio = portrait ? 9 / 16 : 16 / 9;
  const label = props.located?.clip.media?.title ?? props.scene?.title;
  const clip = props.located?.clip;
  const renderedFrame = Math.max(0, Math.min(Math.floor(props.frame + 0.000001), props.total - 1));
  const gradeStack =
    props.comparingOriginal || (proxy && props.proxyHasGrade)
      ? []
      : motionGradeStackAtFrame(
          clip?.grade ??
            (clip
              ? { brightness: clip.brightness ?? 0, saturation: clip.saturation ?? 1 }
              : undefined),
          props.adjustments ?? [],
          renderedFrame,
          props.located?.start ?? 0,
        );
  const transform = sampleMotionTransform(
    clip?.keyframes ?? [],
    renderedFrame - (props.located?.start ?? 0),
  );
  const gradeActive = gradeStack.length > 0;
  const clipId = props.located?.clip.id;
  const sourceIn = clip && (clip.media?.startFrame ?? 0) + clip.inFrame;
  const sourceOut = clip && (clip.media?.startFrame ?? 0) + clip.outFrame;
  const { playing, seekId, volume, sourceVolume, muted } = props;
  const originalLevel = props.sourceAudioDetached ? 0 : sourceVolume;
  function sampleScope(source: CanvasImageSource) {
    if (!scopesEnabled) return;
    const now = performance.now();
    if (
      playing &&
      previousScope.current &&
      previousScope.current.src === src &&
      now - previousScope.current.time < 100
    )
      return;
    previousScope.current = { src, time: now };
    if (!scopeContext.current) {
      const raster = document.createElement("canvas");
      raster.width = 128;
      raster.height = 72;
      scopeContext.current = raster.getContext("2d", { willReadFrequently: true });
    }
    const context = scopeContext.current;
    try {
      if (!context) throw new Error("Canvas is unavailable");
      const { width, height } = context.canvas;
      context.drawImage(source, 0, 0, width, height);
      const signal = measureMotionGrade(
        context.getImageData(0, 0, width, height).data,
        width,
        height,
      );
      setScopeSample({ src, signal });
    } catch {
      scopeContext.current = null;
      setScopeSample({ src, signal: "unavailable" });
    }
  }
  const drawGrade = useStableCallback(() => {
    const element = video.current;
    const target = canvas.current;
    if (!element || element.readyState < 2 || element.seeking) return;
    if (!gradeActive) {
      sampleScope(element);
      return;
    }
    if (!target) return;
    try {
      colorRenderer.current ??= createMotionGradeRenderer(target);
      colorRenderer.current.draw(
        element,
        element.videoWidth,
        element.videoHeight,
        packMotionGradeStack(gradeStack),
        renderedFrame,
        true,
      );
      setShaderReady(true);
      sampleScope(target);
    } catch {
      setShaderReady(false);
      if (scopesEnabled) setScopeSample({ src, signal: "unavailable" });
      props.onGradeRendererFailure?.();
    }
  });
  const releaseCanvas = useStableCallback((element: HTMLCanvasElement | null) => {
    canvas.current = element;
    if (!element) return;
    return () => {
      colorRenderer.current?.dispose();
      colorRenderer.current = null;
      canvas.current = null;
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints the current media frame with the shared grading renderer.
  useEffect(() => {
    drawGrade();
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- media, grade and scope changes invalidate the stable frame painter.
    src,
    props.frame,
    props.comparingOriginal,
    clip?.grade,
    props.adjustments,
    scopesEnabled,
    drawGrade,
  ]);
  const transport = useRef<{
    seekId: number;
    src: string | null | undefined;
    clipId: string | undefined;
    sourceOut: number | undefined;
  } | null>(null);
  const attachVideo = useStableCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (!element) return;
    return () => {
      element.pause();
      video.current = null;
    };
  });

  function syncAudio(frame: number, run: boolean, force = false) {
    if (proxy) return;
    for (const audioClip of props.audio) {
      const element = audioNodes.current.get(audioClip.id);
      if (!element) continue;
      const position = audioClip.inFrame + frame - audioClip.startFrame;
      const active = run && frame >= audioClip.startFrame && position < audioClip.outFrame;
      if (!active) {
        if (!element.paused) element.pause();
        continue;
      }
      const time = position / MOTION_FPS;
      if (
        element.readyState >= 1 &&
        (force || element.paused || Math.abs(element.currentTime - time) > 0.18)
      ) {
        element.currentTime = time;
      }
      if (element.paused) void element.play().catch(() => undefined);
    }
  }

  function applyPlayback(seek: boolean, run = props.playing) {
    const media = video.current;
    if (!media || !props.located) {
      if (run) props.onPlaying(false);
      return;
    }
    media.volume = props.muted ? 0 : props.volume * (proxy ? 1 : originalLevel);
    if (media.readyState < 1) return;
    const seconds =
      (proxy
        ? props.frame >= props.total
          ? props.total - 1
          : props.frame
        : props.located.sourceFrame) / MOTION_FPS;
    if (seek) media.currentTime = seconds;
    if (run)
      void media.play().catch((error: unknown) => {
        if (
          video.current === media &&
          !(error instanceof DOMException && error.name === "AbortError")
        )
          props.onPlaying(false);
      });
    else media.pause();
    syncAudio(props.frame, run && !media.paused && !media.seeking, seek);
  }
  const syncPlayback = useEffectEvent(applyPlayback);

  const tick = useEffectEvent(() => {
    const media = video.current;
    const placed = props.located;
    if (!media || !placed || media.paused || media.seeking || media.readyState < 2) {
      syncAudio(props.frame, false);
      return;
    }
    const source = Math.floor(media.currentTime * MOTION_FPS + 0.001);
    if (proxy) {
      const next = Math.min(source, props.total);
      if (next !== props.frame) props.onFrame(next);
      return;
    }
    const offset = placed.clip.media?.startFrame ?? 0;
    if (source >= offset + placed.clip.outFrame) {
      props.onFrame(placed.end);
      return;
    }
    const next = Math.max(placed.start, placed.start + source - offset - placed.clip.inFrame);
    if (next !== props.frame) props.onFrame(next);
    syncAudio(next, true);
  });

  // The seek ID changes only for user seeks; ordinary clock updates never seek the media.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies the editor seek to the media element
  useEffect(() => {
    const previous = transport.current;
    transport.current = { seekId, src, clipId, sourceOut };
    syncPlayback(
      previous?.seekId !== seekId ||
        previous.src !== src ||
        (!proxy && previous.clipId !== clipId && previous.sourceOut !== sourceIn),
      playing,
    );
  }, [seekId, src, proxy, clipId, sourceIn, sourceOut, playing]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes volume to the audio and video elements
  useEffect(() => {
    if (video.current) video.current.volume = muted ? 0 : volume * (proxy ? 1 : originalLevel);
  }, [volume, originalLevel, muted, proxy]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the video clock while the transport is playing
  useEffect(() => {
    if (!playing) return;
    const nodes = audioNodes.current;
    let handle = 0;
    const observe = () => {
      tick();
      handle = requestAnimationFrame(observe);
    };
    handle = requestAnimationFrame(observe);
    return () => {
      cancelAnimationFrame(handle);
      for (const element of nodes.values()) element.pause();
    };
  }, [playing]);

  const toggle = () => {
    if (!src) return;
    if (!playing && props.frame >= props.total) props.onSeek(0);
    props.onPlaying(!playing);
  };
  const transformStyle = {
    transform: `translate(${(transform.x * 100) / (portrait ? 1080 : 1920)}%, ${(transform.y * 100) / (portrait ? 1920 : 1080)}%) rotate(${transform.rotation}deg) scale(${transform.scale})`,
    opacity: transform.opacity,
  };
  function pickColor(event: React.PointerEvent<HTMLVideoElement>) {
    if (!props.pickingColor || playing) return;
    const element = event.currentTarget;
    const bounds = element.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(
        element.videoWidth - 1,
        Math.floor(((event.clientX - bounds.left) * element.videoWidth) / bounds.width),
      ),
    );
    const y = Math.max(
      0,
      Math.min(
        element.videoHeight - 1,
        Math.floor(((event.clientY - bounds.top) * element.videoHeight) / bounds.height),
      ),
    );
    const sample = document.createElement("canvas");
    sample.width = sample.height = 1;
    const ctx = sample.getContext("2d");
    if (!ctx || element.readyState < 2) return;
    try {
      ctx.drawImage(element, x, y, 1, 1, 0, 0, 1, 1);
      const [red, green, blue] = ctx.getImageData(0, 0, 1, 1).data;
      const band = motionHslBandForPixel(red!, green!, blue!);
      if (band) props.onSampleGradeBand?.(band);
    } catch {
      props.onGradeRendererFailure?.();
    }
  }
  return (
    <div
      ref={stage}
      className="mewq-preview-stage group/stage @container min-h-0 min-w-0 overflow-hidden rounded-xl border border-border bg-mewq-inspector"
    >
      <div className="mewq-preview-surface relative grid h-[clamp(12rem,34vh,27rem)] place-items-center overflow-hidden bg-mewq-monitor [container-type:size] group-[:fullscreen]/stage:h-[calc(100dvh-3rem)]">
        {src ? (
          <>
            <video
              ref={attachVideo}
              src={src}
              crossOrigin="anonymous"
              aria-label={label}
              preload="auto"
              playsInline
              onLoadedMetadata={(event) => {
                const { videoWidth, videoHeight } = event.currentTarget;
                setMetadata({ src, portrait: videoHeight > videoWidth });
                applyPlayback(true);
              }}
              onLoadedData={drawGrade}
              onSeeked={drawGrade}
              onPointerDown={pickColor}
              onEnded={(event) => {
                if (event.currentTarget.ended && props.located && props.playing)
                  props.onFrame(proxy ? props.total : props.located.end);
              }}
              onError={() => props.onPlaying(false)}
              className="col-start-1 row-start-1 max-h-full max-w-full min-h-0 object-contain"
              style={{
                ...transformStyle,
                opacity: gradeActive && shaderReady ? 0 : transformStyle.opacity,
                ...(props.pickingColor && { cursor: "crosshair" }),
              }}
            />
            <canvas
              ref={releaseCanvas}
              aria-hidden
              className="pointer-events-none col-start-1 row-start-1 max-h-full max-w-full min-h-0 object-contain"
              style={{
                ...transformStyle,
                visibility: gradeActive && shaderReady ? "visible" : "hidden",
              }}
            />
            {captions.length ? (
              <div
                className="pointer-events-none absolute top-1/2 left-1/2 flex -translate-1/2 flex-col justify-end text-center font-bold leading-tight wrap-anywhere whitespace-pre-line text-white"
                data-motion-preview-captions
                style={{
                  width: `min(100cqw, ${100 * pictureRatio}cqh)`,
                  height: `min(100cqh, ${100 / pictureRatio}cqw)`,
                  padding: `min(${portrait ? 4.5 : 8}cqh, ${portrait ? 8 : 4.5}cqw)`,
                  fontSize: `min(${portrait ? 2.42 : 4.3}cqh, ${portrait ? 4.3 : 2.42}cqw)`,
                  color: motionCaptionColors[props.captionStyle ?? "white"],
                  textShadow: "1px 1px 2px black, -1px -1px 2px black, 0 0 3px black",
                }}
              >
                {captions.map(({ id, startMs, text }) => (
                  <span key={`${id}:${startMs}`}>{text}</span>
                ))}
              </div>
            ) : null}
            {!playing && !props.pickingColor ? (
              <button
                type="button"
                aria-label={gt("Play {name}", { name: label ?? gt("Preview") })}
                onClick={toggle}
                className="absolute top-1/2 left-1/2 grid size-12 -translate-1/2 cursor-pointer place-items-center rounded-full border border-white/20 bg-black/65 text-white hover:bg-black/85 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <PlayIcon className="size-5 fill-current" />
              </button>
            ) : null}
            {props.comparingOriginal ? (
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/75 px-2 py-1 text-xs font-medium text-white">
                <T>Original color</T>
              </span>
            ) : null}
          </>
        ) : (
          <p className="px-3 text-center text-sm text-white/70">
            <T>This scene is ready to render.</T>
          </p>
        )}
        {!proxy
          ? props.audio.map((clip) => (
              <TimelineAudio
                key={clip.id}
                clip={clip}
                src={props.urls.get(clip.path)}
                level={muted ? 0 : volume}
                nodes={audioNodes}
              />
            ))
          : null}
      </div>
      <div className="flex h-11 shrink-0 items-center gap-2 border-t border-border px-2.5">
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Return to start")}
          disabled={!props.total}
          onClick={() => props.onSeek(0)}
        >
          <SkipBackIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={playing ? gt("Pause video") : gt("Play video")}
          disabled={!src}
          onClick={toggle}
        >
          {playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
        </Button>
        <output className="shrink-0 font-mono text-xs tabular-nums">
          {motionClock(props.frame)}{" "}
          <span className="text-muted-foreground">/ {motionClock(props.total)}</span>
        </output>
        <input
          aria-label={gt("Playback position")}
          className="min-w-0 flex-1 cursor-pointer accent-mewq-accent"
          type="range"
          min={0}
          max={props.total || 1}
          step="any"
          value={props.frame}
          onChange={(event) => {
            if (playing) props.onPlaying(false);
            props.onSeek(quantizeMotionSeek(event.currentTarget.valueAsNumber, props.total));
          }}
        />
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Mute preview")}
          aria-pressed={muted}
          onClick={props.onMuted}
        >
          {muted ? <VolumeXIcon /> : <Volume2Icon />}
        </Button>
        <input
          aria-label={gt("Preview volume")}
          className="hidden w-13 cursor-pointer accent-mewq-accent @min-[40rem]:block"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={muted ? 0 : volume}
          onChange={(event) => props.onVolume(event.currentTarget.valueAsNumber)}
        />
        {props.colorScopes ? (
          <Button
            size="xs"
            variant={scopesEnabled ? "motion" : "ghost-muted"}
            aria-label={gt("Color scopes")}
            aria-expanded={scopesEnabled}
            aria-controls={scopesId}
            title={gt("Color scopes")}
            disabled={!src}
            onClick={() => {
              if (!scopesEnabled) {
                previousScope.current = null;
                setScopeSample(undefined);
              }
              props.colorScopes?.onOpenChange(!scopesEnabled);
            }}
          >
            <ActivityIcon />
            <span className="hidden @min-[34rem]:inline">
              <T>Color scopes</T>
            </span>
          </Button>
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("Fullscreen")}
          disabled={!src}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void stage.current?.requestFullscreen().catch(() => undefined);
          }}
        >
          <MaximizeIcon />
        </Button>
      </div>
      {scopesEnabled ? (
        <MewqGradeScopes
          id={scopesId}
          signal={scopeSample?.src === src ? (scopeSample?.signal ?? null) : null}
        />
      ) : null}
    </div>
  );
}

function TimelineAudio({
  clip,
  src,
  level,
  nodes,
}: {
  clip: MotionAudioClip;
  src: string | null | undefined;
  level: number;
  nodes: RefObject<Map<string, HTMLAudioElement>>;
}) {
  const element = useRef<HTMLAudioElement | null>(null);
  const { id, volume } = clip;
  const attach = useStableCallback((node: HTMLAudioElement | null) => {
    element.current = node;
    if (!node) return;
    nodes.current.set(id, node);
    return () => {
      node.pause();
      nodes.current.delete(id);
      element.current = null;
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- volume has no JSX property on HTML audio
  useEffect(() => {
    if (src && element.current) element.current.volume = level * volume;
  }, [level, volume, src]);
  if (!src) return null;
  return <audio src={src} preload="auto" ref={attach} />;
}
