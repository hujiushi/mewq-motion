import {
  MOTION_FPS,
  MOTION_MAX_FRAMES,
  type MotionAdjustment,
  type MotionAudioAnalysis,
  type MotionAudioClip,
} from "@t3tools/contracts";
import { motionCaptionClock, type PlacedMotionCaption } from "@t3tools/shared/motionCaptions";
import { T, useGT, useMessages } from "gt-react";
import {
  AudioLinesIcon,
  CheckIcon,
  CaptionsIcon,
  ChevronDownIcon,
  ClapperboardIcon,
  LayersIcon,
  LocateFixedIcon,
  MagnetIcon,
  MapPinPlusIcon,
  MicIcon,
  Music2Icon,
  PlusIcon,
  ScissorsIcon,
  Trash2Icon,
  Volume2Icon,
  XIcon,
} from "lucide-react";
import type { PointerEvent, ReactNode } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { isEditableFocused } from "../../lib/editableFocus";
import { observeResize } from "../../lib/observeResize";
import { useClientSettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { MotionScene } from "./motionManifest";
import { MewqAudioWaveform, placedSoundtrackBeats } from "./MewqAudioWaveform";
import { motionTime } from "./MewqTimelinePlayer";
import { motionColorTrackName } from "./MewqGradePresetLibrary";
import {
  editMotionRange,
  motionClock,
  motionRulerScale,
  quantizeMotionSeek,
  type MotionRangeEdit,
  type PlacedTimelineClip,
} from "./motionTimeline";
import "./MewqTimeline.css";

export type MotionSelectionGesture = "single" | "range" | "toggle";
const snapPixels = 8;
const minimumHeight = 160;
const heightKey = "mewq:timeline-height";
function heightLimit(compact: boolean | undefined) {
  const normalLimit = Math.floor(window.innerHeight * 0.68);
  const reserved = compact ? 480 : window.innerHeight <= 640 ? 320 : 0;
  return Math.max(minimumHeight, Math.min(normalLimit, window.innerHeight - reserved));
}

interface TimelineProps {
  readonly placed: readonly PlacedTimelineClip[];
  readonly scenes: ReadonlyMap<string, MotionScene>;
  readonly urls: ReadonlyMap<string, string | null>;
  readonly audio: readonly MotionAudioClip[];
  readonly captions?: readonly PlacedMotionCaption[];
  readonly selectedCaption?: string | null;
  readonly onOpenCaptions?: (() => void) | undefined;
  readonly onSelectCaption?: ((caption: PlacedMotionCaption) => void) | undefined;
  readonly audioAnalysis?: ReadonlyMap<string, MotionAudioAnalysis>;
  readonly compactForScopes?: boolean;
  readonly sourceVolume: number;
  readonly selected: ReadonlySet<string>;
  readonly adjustments: readonly MotionAdjustment[];
  readonly readOnly?: boolean;
  readonly frame: number;
  readonly total: number;
  readonly canSplit: boolean;
  readonly canImportAudio: boolean;
  readonly reviewControls?: ReactNode;
  readonly reviewMarks?: readonly { id: string; frame: number; text: string }[] | undefined;
  readonly onAddReviewMark?: (() => void) | undefined;
  readonly onSeek: (frame: number) => void;
  readonly onScrubStart: () => void;
  readonly onSelectVideo: (clip: PlacedTimelineClip, gesture: MotionSelectionGesture) => void;
  readonly onSelectAudio: (clip: MotionAudioClip, gesture: MotionSelectionGesture) => void;
  readonly onMarquee: (ids: string[]) => void;
  readonly onSelectAdjustment: (id: string, gesture: MotionSelectionGesture) => void;
  readonly onAddAdjustment?: (() => void) | undefined;
  readonly onEditAdjustment: (id: string, start: number, end: number, trim: boolean) => void;
  readonly onRemoveAdjustment?: ((id: string) => void) | undefined;
  readonly onRemoveSelection?: (() => void) | undefined;
  readonly onMoveAudio?: ((id: string, start: number) => void) | undefined;
  readonly onReorder: (source: string, target: string) => void;
  readonly onSplit: () => void;
  readonly onImport: (lane: "voice" | "music") => void;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface MarqueeGesture {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  clientX: number;
  clientY: number;
  moved: boolean;
}

interface DraggableRange {
  readonly id: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly audio?: boolean;
}

interface RangeGesture {
  readonly clip: DraggableRange;
  readonly pointerId: number;
  readonly mode: MotionRangeEdit;
  readonly origin: number;
  readonly clientX: number;
  moved: boolean;
}

export function MewqTimeline(props: TimelineProps) {
  const gt = useGT();
  const resolve = useMessages();
  const snapLabel = gt("Snap clips to the playhead");
  const beatSnapLabel = gt("Snap to strong beats");
  const revealLabel = gt("Show playhead (double Shift)");
  const audioTrackNames = {
    source: gt("Clip audio"),
    voice: gt("Narration"),
    music: gt("Music"),
  };
  const selectedClips = [
    ...props.placed
      .filter(({ clip }) => props.selected.has(clip.id))
      .map(({ clip, start, end }) => ({
        id: clip.id,
        label: clip.media?.title ?? props.scenes.get(clip.sceneId)?.title ?? gt("Video"),
        track: gt("Video"),
        start,
        end,
      })),
    ...props.audio
      .filter(({ id }) => props.selected.has(id))
      .map((clip) => ({
        id: clip.id,
        label: clip.label,
        track: audioTrackNames[clip.lane],
        start: clip.startFrame,
        end: clip.startFrame + clip.outFrame - clip.inFrame,
      })),
    ...props.adjustments
      .filter(({ id }) => props.selected.has(id))
      .map((clip) => ({
        id: clip.id,
        label: motionColorTrackName(resolve, clip.presetId),
        track: gt("Color tracks"),
        start: clip.startFrame,
        end: clip.endFrame,
      })),
  ];
  const rangeModifier = useClientSettings((settings) => settings.motionRangeSelection);
  const toggleModifier = useClientSettings((settings) => settings.motionToggleSelection);
  function selectionGesture(
    event: Pick<MouseEvent, "shiftKey" | "ctrlKey" | "altKey" | "metaKey">,
  ): MotionSelectionGesture {
    const pressed = {
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      disabled: false,
    };
    return pressed[toggleModifier] ? "toggle" : pressed[rangeModifier] ? "range" : "single";
  }
  const scroll = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const scrubOffset = useRef(0);
  const zoomValue = useRef(1);
  const marqueeGesture = useRef<MarqueeGesture | null>(null);
  const marqueeAnimation = useRef<number | undefined>(undefined);
  const rangeGesture = useRef<RangeGesture | null>(null);
  const suppressRangeClick = useRef(false);
  const resizeGesture = useRef<{ id: number; y: number; height: number; next: number } | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(960);
  const [rulerOffset, setRulerOffset] = useState(0);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [beatSnapEnabled, setBeatSnapEnabled] = useState(false);
  const [height, setHeight] = useState(() => {
    const stored = Number(localStorage.getItem(heightKey));
    return Number.isFinite(stored) && stored >= minimumHeight ? stored : 340;
  });
  const [dragging, setDragging] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [rangePreview, setRangePreview] = useState<{
    id: string;
    startFrame: number;
    endFrame: number;
    snapped: boolean;
  } | null>(null);
  const showAdjustments = !props.readOnly;
  const showReviewRuler = Boolean(props.onAddReviewMark);
  const trackEnd = Math.max(
    props.total,
    ...props.audio.map((clip) => clip.startFrame + clip.outFrame - clip.inFrame),
    ...props.adjustments.map(({ endFrame }) => endFrame),
    0,
  );
  const range = Math.max(trackEnd + Math.min(150, Math.ceil(trackEnd * 0.05)), 4 * MOTION_FPS);
  const hasExportOverflow = trackEnd > props.total;
  const maximumZoom = Math.max(12, (100 * range) / viewportWidth);
  const activeZoom = Math.min(zoom, maximumZoom);
  const rulerWidth = viewportWidth * activeZoom;
  const pixelsPerFrame = rulerWidth / range;
  const visibleFrom = Math.max(0, Math.floor((rulerOffset - viewportWidth / 4) / pixelsPerFrame));
  const visibleTo = Math.ceil((rulerOffset + viewportWidth * 1.25) / pixelsPerFrame);
  const soundtrackLane = props.audio.some(({ lane }) => lane === "music") ? "music" : "source";
  const soundtracks = props.audio.filter(({ lane }) => lane === soundtrackLane);
  const hasStrongBeats = soundtracks.some(
    ({ path }) => props.audioAnalysis?.get(path)?.hits.length,
  );
  const { unit, units, frameUnit, major, minor } = motionRulerScale(range, rulerWidth);
  const playheadTime =
    unit === "frames"
      ? `${motionTime(Math.floor(props.frame + 0.000001), true)}f`
      : motionClock(props.frame, unit === "seconds" ? 1 : 3);
  const position = (frame: number) => `${(100 * frame) / range}%`;
  const exportEnd = position(props.total);
  const firstLabel = Math.max(
    0,
    Math.floor(((rulerOffset - viewportWidth / 2) * units) / rulerWidth / major) * major,
  );
  const lastLabel = Math.min(units, ((rulerOffset + viewportWidth * 1.5) * units) / rulerWidth);
  const ticks = Array.from(
    { length: Math.max(0, Math.floor((lastLabel - firstLabel) / major) + 1) },
    (_, index) => firstLabel + index * major,
  );
  function closestBeat(edges: readonly number[], max: number, excludedId?: string) {
    if (!beatSnapEnabled || !hasStrongBeats || pixelsPerFrame <= 0) return undefined;
    let nearest: number | undefined;
    let distance = snapPixels / pixelsPerFrame;
    for (const soundtrack of soundtracks) {
      if (soundtrack.id === excludedId) continue;
      const hits = props.audioAnalysis?.get(soundtrack.path)?.hits ?? [];
      for (const edge of edges) {
        for (const frame of placedSoundtrackBeats(
          hits,
          soundtrack,
          Math.max(0, edge - distance),
          Math.min(max, edge + distance),
        )) {
          const gap = Math.abs(edge - frame);
          if (gap <= distance) {
            distance = gap;
            nearest = frame;
          }
        }
      }
    }
    return nearest;
  }

  function seek(clientX: number) {
    const frame = frameAt(clientX) - scrubOffset.current;
    props.onSeek(quantizeMotionSeek(closestBeat([frame], props.total) ?? frame, props.total));
  }

  function scrubStart(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    props.onScrubStart();
    const onHandle = event.currentTarget instanceof HTMLButtonElement;
    if (onHandle) event.currentTarget.focus({ preventScroll: true });
    scrubOffset.current = onHandle ? frameAt(event.clientX) - props.frame : 0;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!onHandle) seek(event.clientX);
  }

  function scrubMove(event: PointerEvent<HTMLElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event.clientX);
  }

  function frameAt(clientX: number) {
    const rect = canvas.current?.getBoundingClientRect();
    return rect?.width ? ((clientX - rect.left) * range) / rect.width : 0;
  }

  function editRange(clip: DraggableRange, mode: MotionRangeEdit, delta: number, magnetic = false) {
    const width = canvas.current?.getBoundingClientRect().width ?? 0;
    const limit = clip.audio ? MOTION_MAX_FRAMES : props.total;
    const tolerance = width ? (snapPixels * range) / width : 0;
    const before = editMotionRange(
      clip,
      mode,
      delta,
      limit,
      magnetic && snapEnabled && width ? { frame: Math.round(props.frame), tolerance } : undefined,
    );
    const edges =
      mode === "move"
        ? [clip.startFrame + delta, clip.endFrame + delta]
        : [(mode === "start" ? clip.startFrame : clip.endFrame) + delta];
    const beat = magnetic && !before.snapped ? closestBeat(edges, limit, clip.id) : undefined;
    return {
      id: clip.id,
      ...(beat === undefined
        ? before
        : editMotionRange(clip, mode, delta, limit, { frame: Math.round(beat), tolerance })),
    };
  }

  function rangeHandles(clip: DraggableRange, mode: MotionRangeEdit) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        suppressRangeClick.current = false;
        if (
          props.readOnly ||
          event.button !== 0 ||
          !props.total ||
          selectionGesture(event) !== "single"
        )
          return;
        rangeGesture.current = {
          clip,
          pointerId: event.pointerId,
          mode,
          origin: frameAt(event.clientX),
          clientX: event.clientX,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const gesture = rangeGesture.current;
        if (gesture?.pointerId !== event.pointerId) return;
        gesture.moved ||= Math.abs(event.clientX - gesture.clientX) >= 3;
        if (gesture.moved)
          setRangePreview(
            editRange(gesture.clip, gesture.mode, frameAt(event.clientX) - gesture.origin, true),
          );
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const gesture = rangeGesture.current;
        if (gesture?.pointerId !== event.pointerId) return;
        rangeGesture.current = null;
        setRangePreview(null);
        if (!gesture.moved || !props.total) return;
        suppressRangeClick.current = true;
        const next = editRange(
          gesture.clip,
          gesture.mode,
          frameAt(event.clientX) - gesture.origin,
          true,
        );
        if (clip.audio) props.onMoveAudio?.(clip.id, next.startFrame);
        else props.onEditAdjustment(clip.id, next.startFrame, next.endFrame, mode !== "move");
      },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
        if (rangeGesture.current?.pointerId !== event.pointerId) return;
        rangeGesture.current = null;
        setRangePreview(null);
      },
    };
  }

  function zoomAt(value: number, viewportX: number) {
    const viewport = scroll.current;
    const rail = canvas.current;
    const next = Math.min(maximumZoom, Math.max(1, value));
    if (
      !viewport ||
      !rail ||
      !rail.offsetWidth ||
      next === Math.min(zoomValue.current, maximumZoom)
    )
      return;
    const anchoredFraction = (viewport.scrollLeft + viewportX) / rail.offsetWidth;
    zoomValue.current = next;
    rail.style.width = `${next * 100}%`;
    viewport.scrollLeft = anchoredFraction * rail.offsetWidth - viewportX;
    setRulerOffset(viewport.scrollLeft);
    setZoom(next);
  }

  function revealPlayhead() {
    const viewport = scroll.current;
    const rail = canvas.current;
    if (viewport && rail)
      viewport.scrollLeft = (rail.offsetWidth * props.frame) / range - viewport.clientWidth / 2;
  }

  function setPaneHeight(value: number, persist = false) {
    const next = Math.min(
      heightLimit(props.compactForScopes),
      Math.max(minimumHeight, Math.round(value)),
    );
    setHeight(next);
    if (persist) localStorage.setItem(heightKey, String(next));
    return next;
  }

  const revealCurrentPlayhead = useEffectEvent(revealPlayhead);
  const wheel = useEffectEvent((event: WheelEvent) => {
    const viewport = scroll.current;
    if (!viewport || event.altKey) return;
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      event.preventDefault();
      viewport.scrollLeft += (event.deltaX || event.deltaY) * scale;
    } else if (event.deltaY !== 0) {
      event.preventDefault();
      const viewportX = event.clientX - viewport.getBoundingClientRect().left;
      zoomAt(
        Math.min(zoomValue.current, maximumZoom) * Math.exp(-event.deltaY * scale * 0.0025),
        viewportX,
      );
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measure the ruler and register a non-passive wheel listener.
  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const stopObserving = observeResize(viewport, () => {
      if (viewport.clientWidth) setViewportWidth(viewport.clientWidth);
    });
    const listener = (event: WheelEvent) => wheel(event);
    viewport.addEventListener("wheel", listener, { passive: false });
    return () => {
      stopObserving();
      viewport.removeEventListener("wheel", listener);
      cancelAnimationFrame(marqueeAnimation.current ?? 0);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Recognizes two released Shift taps while this timeline is visible.
  useEffect(() => {
    let down: number | null = null;
    let lastTap: number | null = null;
    const reset = () => {
      down = null;
      lastTap = null;
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "Shift" ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        (event.target instanceof Element && event.target.closest("[role=dialog]"))
      ) {
        reset();
      } else if (!event.repeat && down === null) down = performance.now();
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.key !== "Shift" || down === null) return;
      const now = performance.now();
      if (now - down > 350) {
        reset();
        return;
      }
      down = null;
      if (lastTap !== null && now - lastTap <= 350) {
        lastTap = null;
        if (panel.current?.getClientRects().length) revealCurrentPlayhead();
      } else lastTap = now;
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", reset);
    window.addEventListener("pointerdown", reset);
    window.addEventListener("wheel", reset, { passive: true });
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", reset);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("wheel", reset);
    };
  }, []);

  function marqueeBox(gesture: MarqueeGesture): Box | undefined {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.min(rect.width, Math.max(0, gesture.clientX - rect.left));
    const y = Math.min(rect.height, Math.max(0, gesture.clientY - rect.top));
    return {
      left: Math.min(gesture.x, x),
      top: Math.min(gesture.y, y),
      width: Math.abs(gesture.x - x),
      height: Math.abs(gesture.y - y),
    };
  }

  function scrollMarquee() {
    if (marqueeAnimation.current !== undefined) return;
    const viewport = scroll.current;
    const gesture = marqueeGesture.current;
    if (!viewport || !gesture?.moved) return;
    const rect = viewport.getBoundingClientRect();
    const nearLeft = gesture.clientX - rect.left;
    const nearRight = rect.right - gesture.clientX;
    const delta =
      nearLeft < 30 && viewport.scrollLeft > 0
        ? -Math.min(18, (30 - nearLeft) / 2)
        : nearRight < 30 && viewport.scrollLeft < viewport.scrollWidth - viewport.clientWidth
          ? Math.min(18, (30 - nearRight) / 2)
          : 0;
    if (!delta) return;
    marqueeAnimation.current = requestAnimationFrame(() => {
      marqueeAnimation.current = undefined;
      viewport.scrollLeft += delta;
      setMarquee(marqueeBox(gesture) ?? null);
      scrollMarquee();
    });
  }

  function startMarquee(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !(event.target instanceof HTMLElement)) return;
    if (!event.target.closest("[data-motion-lane]") || event.target.closest("button")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    marqueeGesture.current = {
      id: event.pointerId,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      clientX: event.clientX,
      clientY: event.clientY,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveMarquee(event: PointerEvent<HTMLDivElement>) {
    const gesture = marqueeGesture.current;
    if (gesture?.id !== event.pointerId) return;
    gesture.clientX = event.clientX;
    gesture.clientY = event.clientY;
    const box = marqueeBox(gesture);
    if (!box) return;
    gesture.moved ||= box.width >= 3 || box.height >= 3;
    if (!gesture.moved) return;
    setMarquee(box);
    scrollMarquee();
  }

  function endMarquee(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const gesture = marqueeGesture.current;
    if (gesture?.id !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    gesture.clientX = event.clientX;
    gesture.clientY = event.clientY;
    const box = gesture.moved ? marqueeBox(gesture) : undefined;
    marqueeGesture.current = null;
    cancelAnimationFrame(marqueeAnimation.current ?? 0);
    marqueeAnimation.current = undefined;
    setMarquee(null);
    if (canceled) return;
    const ids = new Set<string>();
    if (box) {
      for (const item of event.currentTarget.querySelectorAll<HTMLElement>("[data-motion-clip]")) {
        const clip = item.getBoundingClientRect();
        const id = item.dataset.motionClip;
        if (
          id &&
          clip.right >= rect.left + box.left &&
          clip.left <= rect.left + box.left + box.width &&
          clip.bottom >= rect.top + box.top &&
          clip.top <= rect.top + box.top + box.height
        )
          ids.add(id);
      }
    }
    if (selectionGesture(event) !== "single") {
      if (box) props.onMarquee([...new Set([...props.selected, ...ids])]);
    } else props.onMarquee([...ids]);
  }

  const renderAudioLane = (lane: MotionAudioClip["lane"]) => (
    <div
      key={lane}
      className="relative h-9 border-b border-border bg-mewq-studio/75"
      data-motion-lane={lane}
    >
      {props.audio
        .filter((clip) => clip.lane === lane)
        .map((clip) => {
          const length = clip.outFrame - clip.inFrame;
          const start = rangePreview?.id === clip.id ? rangePreview.startFrame : clip.startFrame;
          const signal = props.audioAnalysis?.get(clip.path);
          return (
            <button
              key={clip.id}
              type="button"
              aria-label={
                lane === "source"
                  ? gt("Select clip audio for {name}", { name: clip.label })
                  : clip.label
              }
              data-motion-clip={clip.id}
              data-motion-selected={props.selected.has(clip.id) ? "" : undefined}
              aria-pressed={props.selected.has(clip.id)}
              {...(props.onMoveAudio &&
                rangeHandles(
                  {
                    id: clip.id,
                    startFrame: clip.startFrame,
                    endFrame: clip.startFrame + length,
                    audio: true,
                  },
                  "move",
                ))}
              onClick={(event) => {
                if (event.detail && suppressRangeClick.current) return;
                props.onSelectAudio(clip, selectionGesture(event));
              }}
              className={cn(
                "absolute inset-y-1 flex min-w-0 cursor-pointer items-center overflow-hidden rounded border bg-mewq-audio text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mewq-accent",
                "border-transparent hover:border-white/45",
                props.onMoveAudio && "cursor-grab touch-none active:cursor-grabbing",
              )}
              style={{
                left: position(start),
                width: `calc(${position(length)} - 2px)`,
              }}
            >
              <MewqAudioWaveform
                signal={signal}
                legacyPeaks={signal ? undefined : clip.peaks.length ? clip.peaks : undefined}
                frames={clip.frames}
                startFrame={start}
                inFrame={clip.inFrame}
                outFrame={clip.outFrame}
                minFrame={visibleFrom}
                maxFrame={visibleTo}
                pixelsPerFrame={pixelsPerFrame}
                showBeats={lane === soundtrackLane}
              />
              <span className="relative truncate px-1.5 text-3xs font-medium text-white">
                {clip.label}
              </span>
            </button>
          );
        })}
    </div>
  );

  return (
    <div className="min-w-0">
      {!props.readOnly ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={gt("Resize timeline height")}
          aria-valuemin={minimumHeight}
          aria-valuemax={heightLimit(props.compactForScopes)}
          aria-valuenow={Math.min(heightLimit(props.compactForScopes), height)}
          tabIndex={0}
          className="group flex h-3 cursor-row-resize touch-none items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
          onPointerDown={(event) => {
            if (event.button !== 0 || !panel.current) return;
            const start = panel.current.getBoundingClientRect().height;
            resizeGesture.current = {
              id: event.pointerId,
              y: event.clientY,
              height: start,
              next: start,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const gesture = resizeGesture.current;
            if (gesture?.id === event.pointerId)
              gesture.next = setPaneHeight(gesture.height + gesture.y - event.clientY);
          }}
          onLostPointerCapture={(event) => {
            const gesture = resizeGesture.current;
            if (gesture?.id !== event.pointerId) return;
            resizeGesture.current = null;
            setPaneHeight(gesture.next, true);
          }}
          onDoubleClick={() => setPaneHeight(340, true)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            setPaneHeight(
              (panel.current?.getBoundingClientRect().height ?? height) +
                (event.key === "ArrowUp" ? 16 : -16),
              true,
            );
          }}
        >
          <span className="pointer-events-none h-0.5 w-14 rounded-full bg-muted-foreground/45 group-hover:bg-mewq-accent group-active:bg-mewq-accent" />
        </div>
      ) : null}
      <section
        ref={panel}
        aria-label={gt("Timeline")}
        tabIndex={props.onAddReviewMark ? 0 : undefined}
        onKeyDown={(event) => {
          if (
            props.onAddReviewMark &&
            event.key.toLowerCase() === "m" &&
            !event.repeat &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            !event.defaultPrevented &&
            !isEditableFocused()
          ) {
            event.preventDefault();
            props.onAddReviewMark();
          }
        }}
        className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-mewq-inspector"
        style={
          props.readOnly
            ? undefined
            : {
                height: `clamp(${minimumHeight}px, ${height}px, ${props.compactForScopes ? "min(68dvh, calc(100dvh - 480px))" : "var(--mewq-timeline-height-limit, 68dvh)"})`,
              }
        }
      >
        <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-border px-2.5 py-1.5">
          <h2 className="mr-1 text-xs font-semibold">
            <T>Timeline</T>
          </h2>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={!props.canSplit}
            onClick={props.onSplit}
          >
            <ScissorsIcon />
            <T>Split at playhead</T>
          </Button>
          {props.onAddReviewMark ? (
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={props.onAddReviewMark}
              aria-keyshortcuts="M"
            >
              <MapPinPlusIcon />
              <T>Mark at playhead</T>
            </Button>
          ) : null}
          {props.reviewControls}
          <Tooltip>
            <TooltipTrigger
              render={<Button size="icon-xs" variant={snapEnabled ? "motion" : "ghost-muted"} />}
              aria-label={snapLabel}
              aria-pressed={snapEnabled}
              onClick={() => setSnapEnabled((value) => !value)}
            >
              <MagnetIcon />
            </TooltipTrigger>
            <TooltipPopup>{snapLabel}</TooltipPopup>
          </Tooltip>
          {hasStrongBeats ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="icon-xs" variant={beatSnapEnabled ? "motion" : "ghost-muted"} />
                }
                aria-label={beatSnapLabel}
                aria-pressed={beatSnapEnabled}
                onClick={() => setBeatSnapEnabled((value) => !value)}
              >
                <AudioLinesIcon />
              </TooltipTrigger>
              <TooltipPopup>{beatSnapLabel}</TooltipPopup>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={<Button size="icon-xs" variant="ghost-muted" />}
              aria-label={revealLabel}
              onClick={revealPlayhead}
            >
              <LocateFixedIcon />
            </TooltipTrigger>
            <TooltipPopup>{revealLabel}</TooltipPopup>
          </Tooltip>
          {props.total > 0 ? (
            <span className="text-2xs font-medium whitespace-nowrap tabular-nums text-foreground">
              {gt("Export duration {time}", { time: motionClock(props.total) })}
            </span>
          ) : null}
          {hasExportOverflow ? (
            <span className="inline-flex items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground">
              <span
                aria-hidden
                data-motion-export-hatching="legend"
                className="size-2.5 rounded-xs border border-border"
              />
              {gt("Outside export range")}
            </span>
          ) : null}
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            <T>Zoom</T>
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={Math.log(activeZoom) / Math.log(maximumZoom)}
              aria-valuetext={`${Math.round(activeZoom * 100)}%`}
              className="w-16 cursor-pointer accent-mewq-accent"
              onChange={(event) =>
                zoomAt(
                  maximumZoom ** event.currentTarget.valueAsNumber,
                  (scroll.current?.clientWidth ?? 0) / 2,
                )
              }
            />
          </label>
        </div>
        {selectedClips.length > 1 ? (
          <div className="flex min-w-0 shrink-0 items-center gap-2 border-b border-border bg-mewq-accent/8 px-2.5 py-1">
            <Popover>
              <PopoverTrigger render={<Button size="xs" variant="outline" />}>
                <CheckIcon />
                {gt("{count} clips selected", { count: selectedClips.length })}
                <ChevronDownIcon />
              </PopoverTrigger>
              <PopoverPopup width="md" align="start" side="top" padding="compact">
                <ul
                  aria-label={gt("Selected clips")}
                  className="max-h-56 divide-y divide-border overflow-auto"
                >
                  {selectedClips.map(({ id, label, track, start, end }) => (
                    <li key={id} className="flex min-w-0 items-start gap-2 py-1.5">
                      <CheckIcon
                        aria-hidden
                        className="mt-0.5 size-3.5 shrink-0 text-mewq-accent"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium wrap-anywhere">{label}</div>
                        <div className="text-2xs tabular-nums text-muted-foreground">
                          {track} · {motionClock(start)} – {motionClock(end)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </PopoverPopup>
            </Popover>
            <span className="min-w-0 truncate text-2xs text-muted-foreground">
              {selectedClips
                .slice(0, 2)
                .map(({ label }) => label)
                .join(" · ")}
            </span>
            {selectedClips.length > 2 ? (
              <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                +{selectedClips.length - 2}
              </span>
            ) : null}
            {props.onRemoveSelection ? (
              <div className="ml-auto shrink-0">
                <Tooltip>
                  <TooltipTrigger
                    render={<Button size="icon-xs" variant="ghost-destructive" />}
                    aria-label={gt("Remove selected clips")}
                    onClick={props.onRemoveSelection}
                  >
                    <Trash2Icon />
                  </TooltipTrigger>
                  <TooltipPopup>{gt("Remove selected clips")}</TooltipPopup>
                </Tooltip>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1">
          <div className="flex w-28 shrink-0 flex-col border-r border-border bg-mewq-inspector">
            <div
              aria-label={gt("Playhead timecode")}
              className={cn(
                "flex shrink-0 items-center border-b border-border px-2 font-mono text-2xs font-medium tabular-nums text-mewq-accent",
                showReviewRuler ? "h-10" : "h-8",
              )}
              data-motion-timecode
            >
              {playheadTime}
            </div>
            <div className="min-h-0 overflow-hidden">
              <div ref={labels}>
                <TrackLabel icon={<ClapperboardIcon />} className="h-14">
                  <T>Video</T>
                </TrackLabel>
                <TrackLabel icon={<Volume2Icon />}>
                  <T>Clip audio</T>
                </TrackLabel>
                {showAdjustments ? (
                  <>
                    <TrackLabel
                      icon={<LayersIcon />}
                      action={props.onAddAdjustment}
                      actionLabel={gt("Add custom color track")}
                    >
                      <T>Color tracks</T>
                    </TrackLabel>
                    {props.adjustments.map(({ id, presetId }) => (
                      <TrackLabel
                        key={id}
                        icon={<LayersIcon />}
                        className={cn("h-8 pl-2.5", props.selected.has(id) && "text-mewq-accent")}
                      >
                        {motionColorTrackName(resolve, presetId)}
                      </TrackLabel>
                    ))}
                  </>
                ) : null}
                <TrackLabel
                  icon={<MicIcon />}
                  action={props.canImportAudio ? () => props.onImport("voice") : undefined}
                  actionLabel={gt("Import narration")}
                >
                  <T>Narration</T>
                </TrackLabel>
                {props.captions?.length ? (
                  <TrackLabel
                    icon={<CaptionsIcon />}
                    action={props.onOpenCaptions}
                    actionLabel={gt("Edit subtitles")}
                  >
                    <T>Subtitles</T>
                  </TrackLabel>
                ) : null}
                <TrackLabel
                  icon={<Music2Icon />}
                  action={props.canImportAudio ? () => props.onImport("music") : undefined}
                  actionLabel={gt("Import music")}
                >
                  <T>Music</T>
                </TrackLabel>
              </div>
            </div>
          </div>
          <div
            ref={scroll}
            className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain"
            data-motion-timeline-scroll
            onScroll={(event) => {
              setRulerOffset(event.currentTarget.scrollLeft);
              if (labels.current)
                labels.current.style.transform = `translateY(${-event.currentTarget.scrollTop}px)`;
            }}
          >
            <div
              ref={canvas}
              className="relative select-none"
              style={{ width: `${activeZoom * 100}%` }}
              onPointerDown={startMarquee}
              onPointerMove={moveMarquee}
              onPointerUp={endMarquee}
              onPointerCancel={(event) => endMarquee(event, true)}
              onLostPointerCapture={(event) => endMarquee(event, true)}
            >
              <div
                data-motion-ruler
                data-motion-ruler-unit={unit}
                data-motion-minor-step={minor}
                className={cn(
                  "sticky top-0 z-40 cursor-col-resize touch-none select-none overflow-clip border-b border-border bg-mewq-studio",
                  showReviewRuler ? "h-10" : "h-8",
                )}
                onPointerDown={scrubStart}
                onPointerMove={scrubMove}
              >
                {hasExportOverflow ? (
                  <span
                    aria-hidden
                    data-motion-export-hatching="ruler"
                    className="pointer-events-none absolute inset-y-0 right-0 bg-mewq-inspector/30 opacity-60"
                    style={{ left: exportEnd }}
                  />
                ) : null}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5"
                  style={{
                    backgroundImage: `repeating-linear-gradient(to right, var(--mewq-divider) 0 1px, transparent 1px ${position(minor / frameUnit)})`,
                  }}
                />
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className={cn(
                      "pointer-events-none absolute inset-y-0 flex items-start border-l border-border pl-1 font-mono text-3xs whitespace-nowrap tabular-nums text-muted-foreground",
                      showReviewRuler ? "pt-6" : "pt-3.5",
                      tick / frameUnit > props.total && "opacity-60",
                    )}
                    style={{ left: position(tick / frameUnit) }}
                  >
                    {unit === "milliseconds"
                      ? motionClock(tick / frameUnit)
                      : tick % MOTION_FPS === 0
                        ? motionTime(tick)
                        : `${tick % MOTION_FPS}f`}
                  </span>
                ))}
                {props.reviewMarks?.map((mark) => (
                  <Tooltip key={mark.id}>
                    <TooltipTrigger
                      render={<button type="button" />}
                      aria-label={gt("Review mark at {time}", { time: motionClock(mark.frame) })}
                      data-motion-review-mark
                      className="absolute top-3.5 z-[9] grid size-3.5 -translate-x-1/2 place-items-center rounded-sm text-warning-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      style={{ left: `clamp(8px, ${position(mark.frame)}, calc(100% - 8px))` }}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => {
                        props.onScrubStart();
                        props.onSeek(mark.frame);
                      }}
                    >
                      <span className="size-2 rotate-45 rounded-xs bg-current" />
                    </TooltipTrigger>
                    <TooltipPopup side="bottom">{mark.text}</TooltipPopup>
                  </Tooltip>
                ))}
                {props.total > 0 ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 border-l border-dashed border-foreground/75"
                    style={{ left: exportEnd }}
                  />
                ) : null}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 border-l border-mewq-accent"
                  style={{ left: position(props.frame) }}
                />
                <button
                  type="button"
                  data-motion-playhead
                  aria-label={gt("Playhead at {time}", { time: playheadTime })}
                  className={cn(
                    "absolute top-0 z-10 grid w-5 -translate-x-1/2 cursor-col-resize touch-none place-items-start justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring",
                    showReviewRuler ? "h-3.5" : "h-5",
                  )}
                  style={{ left: position(props.frame) }}
                  onPointerDown={scrubStart}
                  onPointerMove={scrubMove}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    props.onSeek(
                      Math.max(
                        0,
                        Math.min(
                          props.total,
                          Math.round(props.frame) + (event.key === "ArrowLeft" ? -1 : 1),
                        ),
                      ),
                    );
                  }}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "h-3 w-3 rounded-b-sm bg-mewq-accent",
                      rangePreview?.snapped && "ring-2 ring-mewq-accent/60",
                    )}
                  />
                </button>
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-0.5 rounded-sm bg-mewq-studio px-1 font-mono text-3xs leading-4 tabular-nums text-mewq-accent"
                  style={{
                    left: `clamp(0.75rem, calc(${position(props.frame)} + 0.65rem), calc(100% - 4.25rem))`,
                  }}
                >
                  {playheadTime}
                </span>
              </div>
              <div
                className="relative h-14 border-b border-border bg-mewq-studio/75"
                data-motion-lane="video"
              >
                {props.placed.map((placed) => {
                  const { clip, start, end } = placed;
                  const scene = props.scenes.get(clip.sceneId);
                  const thumbnail = scene?.thumbnailPath && props.urls.get(scene.thumbnailPath);
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      draggable={!props.readOnly}
                      data-motion-clip={clip.id}
                      data-motion-selected={props.selected.has(clip.id) ? "" : undefined}
                      aria-pressed={props.selected.has(clip.id)}
                      aria-label={clip.media?.title ?? scene?.title}
                      onPointerDown={(event) => {
                        if (event.button === 0) event.currentTarget.focus({ preventScroll: true });
                      }}
                      onClick={(event) => props.onSelectVideo(placed, selectionGesture(event))}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", clip.id);
                        setDragging(clip.id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      onDragOver={(event) => {
                        if (dragging && dragging !== clip.id) event.preventDefault();
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (dragging) props.onReorder(dragging, clip.id);
                        setDragging(null);
                      }}
                      className={cn(
                        "absolute inset-y-1.5 flex min-w-0 cursor-grab flex-col justify-end overflow-hidden rounded-md border bg-mewq-video text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mewq-accent active:cursor-grabbing",
                        "border-transparent hover:border-white/45",
                        dragging === clip.id && "opacity-60",
                      )}
                      style={{
                        left: position(start),
                        width: `calc(${position(end - start)} - 2px)`,
                      }}
                    >
                      {thumbnail ? (
                        <img
                          src={thumbnail}
                          alt=""
                          draggable={false}
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-75"
                        />
                      ) : null}
                      {props.selected.has(clip.id) ? (
                        <span aria-hidden data-motion-selection-check>
                          <CheckIcon className="size-3" />
                        </span>
                      ) : null}
                      <span className="relative w-full truncate bg-black/55 px-1.5 py-0.5 text-2xs font-medium">
                        {clip.media?.title ?? scene?.title}
                      </span>
                      {clip.keyframes?.map((point) => (
                        <span
                          aria-hidden
                          key={point.frame}
                          className="pointer-events-none absolute top-1 size-1.5 rotate-45 bg-mewq-accent"
                          style={{ left: `${(point.frame * 100) / (end - start)}%` }}
                        />
                      ))}
                    </button>
                  );
                })}
              </div>
              {renderAudioLane("source")}
              {showAdjustments ? (
                <>
                  <div
                    className="h-9 border-b border-border bg-mewq-inspector/30"
                    data-motion-color-tracks
                  />
                  {props.adjustments.map((clip) => {
                    const { id, startFrame, endFrame } =
                      rangePreview?.id === clip.id ? rangePreview : clip;
                    const selected = props.selected.has(id);
                    return (
                      <div
                        className="relative h-8 border-b border-border bg-mewq-studio/75"
                        data-motion-lane="adjustment"
                        key={id}
                      >
                        <div
                          data-motion-selected={selected ? "" : undefined}
                          className={cn(
                            "group absolute inset-y-1 min-w-1 overflow-hidden rounded border bg-mewq-accent/20 text-mewq-accent",
                            "border-transparent",
                          )}
                          style={{
                            left: position(startFrame),
                            width: position(endFrame - startFrame),
                          }}
                        >
                          <button
                            type="button"
                            data-motion-clip={id}
                            aria-pressed={selected}
                            className="size-full cursor-grab touch-none truncate px-2.5 text-left text-3xs active:cursor-grabbing"
                            {...rangeHandles(clip, "move")}
                            onClick={(event) => {
                              if (event.detail && suppressRangeClick.current) return;
                              props.onSelectAdjustment(id, selectionGesture(event));
                            }}
                            onKeyDown={(event) => {
                              if (!props.total || !["ArrowLeft", "ArrowRight"].includes(event.key))
                                return;
                              event.preventDefault();
                              const next = editRange(
                                clip,
                                "move",
                                event.key === "ArrowLeft" ? -1 : 1,
                              );
                              props.onEditAdjustment(id, next.startFrame, next.endFrame, false);
                            }}
                          >
                            {motionColorTrackName(resolve, clip.presetId)}
                          </button>
                          {(["start", "end"] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              aria-label={
                                mode === "start"
                                  ? gt("Trim adjustment start")
                                  : gt("Trim adjustment end")
                              }
                              className={cn(
                                "absolute inset-y-0 w-1.5 cursor-ew-resize touch-none bg-mewq-accent/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                                mode === "start" ? "left-0" : "right-0",
                                selected && "opacity-100",
                              )}
                              {...rangeHandles(clip, mode)}
                              onKeyDown={(event) => {
                                if (
                                  !props.total ||
                                  !["ArrowLeft", "ArrowRight"].includes(event.key)
                                )
                                  return;
                                event.preventDefault();
                                const next = editRange(
                                  clip,
                                  mode,
                                  event.key === "ArrowLeft" ? -1 : 1,
                                );
                                props.onEditAdjustment(id, next.startFrame, next.endFrame, true);
                              }}
                            />
                          ))}
                          {props.onRemoveAdjustment ? (
                            <button
                              type="button"
                              aria-label={gt("Remove {name} color track", {
                                name: motionColorTrackName(resolve, clip.presetId),
                              })}
                              className={cn(
                                "absolute top-0 right-2 grid size-4 place-items-center rounded-sm bg-mewq-studio text-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100",
                                selected && "opacity-100",
                              )}
                              onClick={() => props.onRemoveAdjustment?.(id)}
                            >
                              <XIcon className="size-3" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </>
              ) : null}
              {renderAudioLane("voice")}
              {props.captions?.length ? (
                <div
                  className="relative h-9 border-b border-border bg-mewq-studio/75"
                  data-motion-lane="captions"
                >
                  {props.captions.map((cue) => (
                    <Tooltip key={`${cue.id}:${cue.startMs}`}>
                      <TooltipTrigger
                        render={<button type="button" />}
                        aria-pressed={props.selectedCaption === cue.id}
                        disabled={!props.onSelectCaption}
                        data-motion-caption={cue.id}
                        className="absolute inset-y-1.5 min-w-1 truncate rounded border border-warning-foreground/45 bg-warning-foreground/15 px-1.5 text-left text-2xs text-foreground hover:bg-warning-foreground/25 aria-pressed:border-warning-foreground"
                        style={{
                          left: position((cue.startMs * MOTION_FPS) / 1000),
                          width: position(((cue.endMs - cue.startMs) * MOTION_FPS) / 1000),
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={() => props.onSelectCaption?.(cue)}
                      >
                        {cue.text}
                      </TooltipTrigger>
                      <TooltipPopup side="top">
                        {motionCaptionClock(cue.startMs)} · {cue.text}
                      </TooltipPopup>
                    </Tooltip>
                  ))}
                </div>
              ) : null}
              {renderAudioLane("music")}
              {hasExportOverflow ? (
                <div
                  aria-hidden
                  data-motion-export-hatching="tracks"
                  className="pointer-events-none absolute top-8 right-0 bottom-0 z-10 bg-mewq-studio/75 opacity-55"
                  style={{ left: exportEnd }}
                />
              ) : null}
              {props.total > 0 ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-8 bottom-0 z-20 border-l border-dashed border-foreground/75"
                  style={{ left: exportEnd }}
                />
              ) : null}
              <div
                aria-hidden
                data-motion-playhead-line
                data-motion-snapped={rangePreview?.snapped || undefined}
                className={cn(
                  "pointer-events-none absolute inset-y-0 z-30 border-l border-mewq-accent",
                  rangePreview?.snapped && "border-l-2",
                )}
                style={{ left: position(props.frame) }}
              />
              {marquee ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-[35] border border-mewq-accent bg-mewq-accent/15"
                  style={marquee}
                />
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function TrackLabel({
  icon,
  children,
  action,
  actionLabel,
  className,
}: {
  icon: ReactNode;
  children: ReactNode;
  action?: (() => void) | undefined;
  actionLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-1 border-b border-border px-1.5 text-2xs text-muted-foreground [&>svg]:size-3.5 [&>svg]:shrink-0",
        className,
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
      {action ? (
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={actionLabel}
          className="ml-auto"
          onClick={action}
        >
          <PlusIcon />
        </Button>
      ) : null}
    </div>
  );
}
