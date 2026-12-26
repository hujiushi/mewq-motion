import type { MotionGrade } from "@t3tools/contracts";
import {
  MOTION_GRADE_PRESETS,
  packMotionGradeStack,
  sampleMotionGrade,
  scaleMotionPreset,
  type MotionGradePreset,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import { msg, useGT, useMessages } from "gt-react";
import {
  PlusIcon,
  MountainIcon,
  PaletteIcon,
  FilmIcon,
  ContrastIcon,
  WindIcon,
  MoonStarIcon,
  SunIcon,
  WavesIcon,
  SunsetIcon,
  CloudSunIcon,
  SmileIcon,
  HeartIcon,
  ApertureIcon,
  SnowflakeIcon,
  ScrollTextIcon,
  DropletsIcon,
  EclipseIcon,
  SunriseIcon,
  LeafIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { MessageResolver } from "../../i18n/messages";

type Category = MotionGradePreset["category"];
const sample = `${import.meta.env.BASE_URL}mewq-samples/grade.webp`;
const icons = {
  "hd-dehaze": MountainIcon,
  "vivid-hd": PaletteIcon,
  "cinema-film": FilmIcon,
  "teal-orange": ContrastIcon,
  "airy-day": WindIcon,
  "noir-gold": MoonStarIcon,
  "clear-day": SunIcon,
  "blue-distance": WavesIcon,
  "golden-hour": SunsetIcon,
  "cloud-light": CloudSunIcon,
  "natural-skin": SmileIcon,
  "warm-portrait": HeartIcon,
  "soft-studio": ApertureIcon,
  "cool-editorial": SnowflakeIcon,
  "warm-paper": ScrollTextIcon,
  "ink-blue": DropletsIcon,
  "silver-print": EclipseIcon,
  "late-sun": SunriseIcon,
  "quiet-jade": LeafIcon,
} satisfies Record<MotionGradePreset["id"], LucideIcon>;
const categories = [
  { id: "popular", label: msg("Popular", { $context: "color grading preset category" }) },
  { id: "landscape", label: msg("Landscape", { $context: "color grading preset category" }) },
  { id: "portrait", label: msg("Portrait", { $context: "color grading preset category" }) },
  { id: "style", label: msg("Styles", { $context: "color grading preset category" }) },
] as const;
const presetsByCategory = new Map(
  categories.map(({ id }) => [id, MOTION_GRADE_PRESETS.filter((preset) => preset.category === id)]),
);

const copy = {
  "hd-dehaze": [
    msg("HD dehaze"),
    msg("Deepen blacks and sharpen distant detail in hazy landscapes."),
  ],
  "vivid-hd": [
    msg("Vivid HD"),
    msg("Boost muted colors and fine detail while keeping oranges gentle."),
  ],
  "cinema-film": [
    msg("Cinematic film"),
    msg("Roll off highlights with cool shadows, warm light and fine grain."),
  ],
  "teal-orange": [
    msg("Teal and orange"),
    msg("Shift blues toward teal and emphasize warm orange subjects."),
  ],
  "airy-day": [
    msg("Airy daylight"),
    msg("Lift shadows and soften greens for bright outdoor portraits."),
  ],
  "noir-gold": [
    msg("Midnight gold"),
    msg("Mute cool colors and deepen shadows around golden city lights."),
  ],
  "clear-day": [msg("Clear day"), msg("Recover bright skies and bring out landscape detail.")],
  "blue-distance": [msg("Blue distance"), msg("Cool distant scenery and add depth to blues.")],
  "golden-hour": [msg("Golden hour"), msg("Warm late-day light with softer highlights.")],
  "cloud-light": [msg("Overcast light"), msg("Lift shadows and soften contrast on cloudy days.")],
  "natural-skin": [
    msg("Natural skin"),
    msg("Soften facial highlights and keep skin tones restrained."),
  ],
  "warm-portrait": [msg("Warm portrait"), msg("Warm the scene while keeping orange tones gentle.")],
  "soft-studio": [msg("Soft studio"), msg("Reduce contrast and soften facial detail.")],
  "cool-editorial": [
    msg("Cool editorial"),
    msg("Cool the overall palette and retain warm skin tones."),
  ],
  "warm-paper": [msg("Warm paper"), msg("Warmth and muted contrast for archive footage.")],
  "ink-blue": [msg("Ink blue"), msg("Deep cool tones with crisp contrast.")],
  "silver-print": [msg("Silver print"), msg("Black and white with stronger tonal separation.")],
  "late-sun": [msg("Late sun"), msg("Rich warm colors with deeper contrast.")],
  "quiet-jade": [msg("Quiet jade"), msg("Soft contrast with a muted green tint.")],
} as const;

const customColorLabel = msg("Custom color");

export function motionColorTrackName(resolve: MessageResolver, presetId: string | undefined) {
  return resolve(
    presetId && Object.hasOwn(copy, presetId)
      ? copy[presetId as keyof typeof copy][0]
      : customColorLabel,
  );
}

function createPreviewSource(image: HTMLImageElement) {
  const width = 288;
  const height = 162;
  const source = document.createElement("canvas");
  source.width = width;
  source.height = height;
  const ctx = source.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const imageWidth = image.naturalWidth * scale;
  const imageHeight = image.naturalHeight * scale;
  ctx.drawImage(
    image,
    (width - imageWidth) / 2,
    (height - imageHeight) / 2,
    imageWidth,
    imageHeight,
  );
  return source;
}

function renderPreviews(
  source: HTMLCanvasElement,
  canvas: HTMLCanvasElement,
  renderer: ReturnType<typeof createMotionGradeRenderer>,
  presets: readonly MotionGradePreset[],
  strength: number,
) {
  return new Map(
    presets.map(({ id, grade }) => {
      renderer.draw(
        source,
        source.width,
        source.height,
        packMotionGradeStack([sampleMotionGrade(scaleMotionPreset(grade, strength / 100), 0)]),
        0,
        true,
      );
      return [id, canvas.toDataURL("image/jpeg", 0.86)] as const;
    }),
  );
}

export function MewqGradePresetLibrary({
  thumbnail,
  disabled,
  onPreview,
  onAdd,
}: {
  thumbnail: string | null;
  disabled: boolean;
  onPreview: (grade: MotionGrade | null) => void;
  onAdd: (preset: MotionGradePreset) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [category, setCategory] = useState<Category>("popular");
  const [strength, setStrength] = useState(100);
  const presets = presetsByCategory.get(category)!;
  const [previews, setPreviews] = useState<{
    thumbnail: string;
    urls: ReadonlyMap<string, string>;
  } | null>(null);
  const [source, setSource] = useState<{ key: string; canvas: HTMLCanvasElement }>();
  const key = thumbnail || sample;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Decode the signed shot once, falling back to the bundled sample.
  useEffect(() => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const fallback = () => {
      image.onerror = null;
      if (image.getAttribute("src") !== sample) image.src = sample;
    };
    image.onerror = fallback;
    image.onload = () => {
      try {
        setSource({ key, canvas: createPreviewSource(image) });
      } catch {
        fallback();
      }
    };
    image.src = key;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [key]);
  const surfaceRef = useRef<{
    canvas: HTMLCanvasElement;
    renderer: ReturnType<typeof createMotionGradeRenderer>;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep one WebGL context for the library across slider changes.
  useEffect(() => {
    const canvas = document.createElement("canvas");
    try {
      const renderer = createMotionGradeRenderer(canvas);
      surfaceRef.current = { canvas, renderer };
      return () => {
        surfaceRef.current = null;
        renderer.dispose();
      };
    } catch {
      return;
    }
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Coalesce slider input before reading back the visible thumbnails.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || source?.key !== key) return;
    const timer = window.setTimeout(() => {
      try {
        setPreviews({
          thumbnail: key,
          urls: renderPreviews(source.canvas, surface.canvas, surface.renderer, presets, strength),
        });
      } catch {
        setPreviews(null);
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [source, presets, strength, key]);
  const urls = previews?.thumbnail === key ? previews.urls : null;

  return (
    <>
      <div role="group" aria-label={gt("Filter categories")} className="flex flex-wrap gap-1">
        {categories.map(({ id, label }) => (
          <Button
            key={id}
            size="micro"
            variant={category === id ? "motion" : "ghost-muted"}
            aria-pressed={category === id}
            onClick={() => {
              onPreview(null);
              setCategory(id);
            }}
          >
            {m(label)}
          </Button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs">
        {gt("Preset strength")}
        <input
          type="range"
          min={1}
          max={100}
          value={strength}
          aria-label={gt("Preset strength")}
          className="min-w-0 flex-1 accent-mewq-accent"
          onChange={(event) => setStrength(event.currentTarget.valueAsNumber)}
        />
        <span className="tabular-nums">{strength}%</span>
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
        {presets.map((preset) => {
          const grade = scaleMotionPreset(preset.grade, strength / 100);
          const [label, detail] = copy[preset.id];
          const image = urls?.get(preset.id);
          const Icon = icons[preset.id];
          return (
            <Tooltip key={preset.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={gt("Add {name} to a color track", { name: m(label) })}
                    disabled={disabled}
                    className="group min-w-0 overflow-hidden rounded-md border border-border text-left transition-colors hover:border-mewq-accent/65 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                    onPointerEnter={() => {
                      if (!disabled) onPreview(grade);
                    }}
                    onPointerLeave={() => onPreview(null)}
                    onFocus={() => onPreview(grade)}
                    onBlur={() => onPreview(null)}
                    onClick={() => {
                      onPreview(null);
                      onAdd({ ...preset, grade });
                    }}
                  >
                    <span
                      aria-hidden
                      className="relative block aspect-video overflow-hidden"
                      style={{
                        backgroundImage: `linear-gradient(155deg, ${preset.palette.join(", ")})`,
                      }}
                    >
                      {image ? <img alt="" src={image} className="size-full object-cover" /> : null}
                      <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full border border-border bg-background/85 text-foreground group-hover:border-mewq-accent group-hover:text-mewq-accent">
                        <PlusIcon className="size-3" />
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 px-2 py-1.5 text-xs leading-tight">
                      <Icon aria-hidden className="size-3.5 shrink-0 text-mewq-accent" />
                      {m(label)}
                    </span>
                  </button>
                }
              />
              <TooltipPopup>{m(detail)}</TooltipPopup>
            </Tooltip>
          );
        })}
      </div>
    </>
  );
}
