import { MOTION_FPS, type MotionReviewMark, type MotionReviewRegion } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CrosshairIcon, MapPinIcon, MessageSquarePlusIcon, Trash2Icon } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Textarea } from "../ui/textarea";
import { motionClock } from "./motionTimeline";

export function MewqReviewMarkList({
  marks,
  busy,
  onJump,
  onRemove,
  onSend,
}: {
  readonly marks: readonly {
    mark: MotionReviewMark;
    title: string;
    frame: number | undefined;
    current: boolean;
  }[];
  readonly busy: boolean;
  readonly onJump: (frame: number) => void;
  readonly onRemove: (id: string) => void;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="xs" variant="outline" />}>
        <MapPinIcon />
        {gt("Review marks ({count})", { count: marks.length })}
      </PopoverTrigger>
      <PopoverPopup align="end" className="max-w-[calc(100vw-2rem)] w-80">
        <PopoverTitle>
          <T>Review marks</T>
        </PopoverTitle>
        {marks.length ? (
          <ul className="max-h-60 space-y-1 overflow-y-auto py-2">
            {marks.map(({ mark, title, frame, current }) => (
              <li
                key={mark.id}
                className="flex items-start gap-1 rounded-lg border border-border px-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-xs font-medium">
                    {frame === undefined ? null : (
                      <button
                        type="button"
                        className="font-mono text-mewq-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => onJump(frame)}
                      >
                        {motionClock(frame)}
                      </button>
                    )}
                    <span className="truncate">{title}</span>
                  </p>
                  <p className="text-xs wrap-anywhere text-muted-foreground">{mark.text}</p>
                  {!current ? (
                    <p className="text-2xs text-muted-foreground">
                      <T>Earlier scene version</T>
                    </p>
                  ) : null}
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt("Remove review mark")}
                  disabled={busy}
                  onClick={() => onRemove(mark.id)}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-xs text-muted-foreground">
            <T>Mark a moment on the timeline to leave feedback.</T>
          </p>
        )}
        <Button
          size="xs"
          variant="motion"
          disabled={busy || !marks.some(({ current }) => current)}
          onClick={() => {
            setOpen(false);
            onSend();
          }}
        >
          <MessageSquarePlusIcon />
          <T>Revise marked scenes</T>
        </Button>
      </PopoverPopup>
    </Popover>
  );
}

type Point = { x: number; y: number };

function regionBetween(left: Point, right: Point): MotionReviewRegion {
  return {
    left: Math.min(left.x, right.x),
    top: Math.min(left.y, right.y),
    right: Math.max(left.x, right.x),
    bottom: Math.max(left.y, right.y),
  };
}

export function MewqReviewMarkDialog({
  title,
  frame,
  sceneFrame,
  mediaUrl,
  busy,
  error,
  onClose,
  onSave,
}: {
  readonly title: string;
  readonly frame: number;
  readonly sceneFrame: number;
  readonly mediaUrl: string | null;
  readonly busy: boolean;
  readonly error: string;
  readonly onClose: () => void;
  readonly onSave: (text: string, region: MotionReviewRegion | undefined) => void;
}) {
  const gt = useGT();
  const [text, setText] = useState("");
  const [region, setRegion] = useState<MotionReviewRegion>();
  const [selecting, setSelecting] = useState(false);
  const origin = useRef<{ id: number; point: Point } | null>(null);
  function point(event: PointerEvent<HTMLDivElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Mark at playhead</T>
          </DialogTitle>
          <DialogDescription>
            {title} · <span className="font-mono">{motionClock(frame)}</span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {mediaUrl ? (
            <div className="space-y-2">
              <div className="grid place-items-center overflow-hidden rounded-lg bg-mewq-monitor">
                <div className="relative inline-grid max-w-full">
                  <video
                    className="block max-h-48 max-w-full"
                    src={mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={({ currentTarget }) => {
                      currentTarget.currentTime = Math.max(
                        0,
                        Math.min(sceneFrame / MOTION_FPS, currentTarget.duration - 0.001),
                      );
                    }}
                  />
                  {region ? (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute rounded-sm border-2 border-mewq-accent bg-mewq-accent/15"
                      style={{
                        left: `${100 * region.left}%`,
                        top: `${100 * region.top}%`,
                        width: `${100 * (region.right - region.left)}%`,
                        height: `${100 * (region.bottom - region.top)}%`,
                      }}
                    />
                  ) : null}
                  {selecting ? (
                    <div
                      data-motion-mark-region
                      className="absolute inset-0 cursor-crosshair touch-none"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        origin.current = { id: event.pointerId, point: point(event) };
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setRegion(undefined);
                      }}
                      onPointerMove={(event) => {
                        if (origin.current?.id === event.pointerId)
                          setRegion(regionBetween(origin.current.point, point(event)));
                      }}
                      onPointerUp={(event) => {
                        if (origin.current?.id !== event.pointerId) return;
                        const next = regionBetween(origin.current.point, point(event));
                        origin.current = null;
                        setRegion(
                          next.right - next.left >= 0.01 && next.bottom - next.top >= 0.01
                            ? next
                            : undefined,
                        );
                        setSelecting(false);
                      }}
                      onPointerCancel={() => {
                        origin.current = null;
                        setSelecting(false);
                        setRegion(undefined);
                      }}
                    />
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant={selecting ? "motion" : "outline"}
                  aria-pressed={selecting}
                  onClick={() => setSelecting(!selecting)}
                >
                  <CrosshairIcon />
                  <T>Select picture area</T>
                </Button>
                {region ? (
                  <Button size="xs" variant="ghost-muted" onClick={() => setRegion(undefined)}>
                    <T>Clear selection</T>
                  </Button>
                ) : null}
                {selecting ? (
                  <span className="text-xs text-muted-foreground">
                    <T>Drag over the preview.</T>
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
          <label className="grid gap-1.5 text-sm font-medium">
            <T>What should change at this moment?</T>
            <Textarea
              size="sm"
              value={text}
              maxLength={500}
              onChange={(event) => setText(event.currentTarget.value)}
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {gt("Cancel")}
          </Button>
          <Button
            variant="motion"
            disabled={busy || !text.trim()}
            onClick={() => onSave(text.trim(), region)}
          >
            <T>Save review mark</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
