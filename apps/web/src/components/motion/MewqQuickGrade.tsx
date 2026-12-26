import type { MotionGrade } from "@t3tools/contracts";
import {
  MOTION_GRADE_PRESETS,
  packMotionGradeStack,
  sampleMotionGrade,
  scaleMotionPreset,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import { msg, useGT, useMessages } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { matchColor, measureColor } from "./motionColorMatch";

type Look = { name: string; grade: MotionGrade | null };
export type QuickGrade = { look: Look; strength: number };
export const originalGrade: QuickGrade = { look: { name: "", grade: null }, strength: 75 };
export function effectiveGrade({ look, strength }: QuickGrade) {
  return look.grade && strength ? scaleMotionPreset(look.grade, strength / 100) : null;
}

function measure(source: CanvasImageSource) {
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 120;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return measureColor(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

async function referenceMatch(thumbnail: string, file: File) {
  const image = new Image();
  image.src = thumbnail;
  await image.decode();
  const reference = await createImageBitmap(file);
  try {
    return matchColor(measure(image), measure(reference));
  } finally {
    reference.close();
  }
}

function makePreview(image: HTMLImageElement, looks: { grade: MotionGrade | null }[]) {
  const surface = document.createElement("canvas");
  const renderer = createMotionGradeRenderer(surface);
  try {
    return looks.map(({ grade }) => {
      if (!grade) return image.src;
      renderer.draw(
        image,
        image.naturalWidth,
        image.naturalHeight,
        packMotionGradeStack([sampleMotionGrade(grade, 0)]),
        0,
        true,
      );
      return surface.toDataURL("image/jpeg", 0.9);
    });
  } finally {
    renderer.dispose();
  }
}

const presets = [
  ["cinema-film", msg("Cinematic film")],
  ["clear-day", msg("Clear day")],
  ["silver-print", msg("Black and white")],
  ["golden-hour", msg("Golden hour")],
  ["cool-editorial", msg("Cool editorial")],
] as const;
const previewLooks = [
  { name: null, grade: null },
  ...presets.map(([id, name]) => ({
    name,
    grade: MOTION_GRADE_PRESETS.find((item) => item.id === id)!.grade,
  })),
];

export function MewqQuickGrade({
  thumbnail,
  value,
  onChange,
}: {
  thumbnail: string;
  value: QuickGrade;
  onChange: (grade: QuickGrade) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const [images, setImages] = useState<{ thumbnail: string; urls: string[] }>();
  const m = useMessages();
  const looks = previewLooks.map(({ name, grade }) => ({ name: name ? m(name) : "", grade }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Generate thumbnails only when the selected local frame changes.
  useEffect(() => {
    const image = new Image();
    image.src = thumbnail;
    let active = true;
    void image
      .decode()
      .then(() => {
        if (active) setImages({ thumbnail, urls: makePreview(image, previewLooks) });
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [thumbnail]);
  const urls = images?.thumbnail === thumbnail ? images.urls : undefined;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{gt("Style presets")}</h3>
        <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
          {gt("Match a photo")}
        </Button>
        <input
          className="hidden"
          type="file"
          accept="image/*"
          ref={input}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            setError(false);
            void referenceMatch(thumbnail, file)
              .then((grade) => onChange({ look: { name: file.name, grade }, strength: 100 }))
              .catch(() => setError(true));
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {looks.map((look, i) => (
          <button
            type="button"
            key={look.name}
            aria-pressed={value.look.name === look.name}
            className="relative aspect-video overflow-hidden rounded-xl border-2 border-transparent aria-pressed:border-mewq-accent hover:border-mewq-accent/70"
            onClick={() => onChange({ ...value, look })}
          >
            <img alt="" className="size-full object-cover" src={urls?.[i] ?? thumbnail} />
            <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 to-transparent px-1 pt-4 pb-1 text-xs text-white">
              {look.name || gt("Original")}
            </span>
          </button>
        ))}
      </div>
      {value.look.name && !looks.some((look) => value.look.name === look.name) ? (
        <p className="truncate text-xs text-mewq-accent">{value.look.name}</p>
      ) : null}
      {error && <p role="alert">{gt("Could not sample the image or video. Try another shot.")}</p>}
      <label className="flex items-center gap-2 text-xs">
        {gt("Preset strength")}
        <input
          type="range"
          min={0}
          max={100}
          disabled={!value.look.grade}
          value={value.strength}
          className="min-w-0 flex-1 accent-mewq-accent"
          onChange={(e) => onChange({ ...value, strength: e.currentTarget.valueAsNumber })}
        />
        <span className="tabular-nums">{value.strength}%</span>
      </label>
      <Button variant="outline" onClick={() => onChange(originalGrade)}>
        {gt("Restore original")}
      </Button>
    </>
  );
}

export function QuickComparison({ thumbnail, value }: { thumbnail: string; value: QuickGrade }) {
  const gt = useGT();
  const [split, setSplit] = useState(50);
  const [preview, setPreview] = useState<{ thumbnail: string; url: string }>();
  const [error, setError] = useState(false);
  const grade = value.look.grade && value.strength > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Only redraw the comparison frame after the strength slider settles.
  useEffect(() => {
    const selected = effectiveGrade(value);
    if (!selected) return;
    const image = new Image();
    image.src = thumbnail;
    let active = true;
    const timer = window.setTimeout(() => {
      void image
        .decode()
        .then(() => {
          if (!active) return;
          const url = makePreview(image, [{ grade: selected }])[0]!;
          setPreview({ thumbnail, url });
          setError(false);
        })
        .catch(() => {
          if (active) setError(true);
        });
    }, 80);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [thumbnail, value]);
  return (
    <div className="relative grid h-full min-h-0 place-items-center overflow-hidden bg-black">
      <img alt={gt("Original")} src={thumbnail} className="absolute size-full object-contain" />
      {grade && error ? (
        <p className="absolute bottom-2 rounded bg-black/70 p-2 text-white" role="alert">
          {gt("Could not sample the image or video. Try another shot.")}
        </p>
      ) : null}
      {grade && preview?.thumbnail === thumbnail && !error ? (
        <>
          <img
            alt={gt("Color grading")}
            src={preview.url}
            className="absolute size-full object-contain"
            style={{ clipPath: "inset(0 0 0 " + split + "%)" }}
          />
          <div
            className="absolute inset-y-0 flex w-px items-center justify-center bg-white"
            style={{ left: split + "%" }}
          >
            <span className="rounded-full border border-white bg-black/70 px-2 py-1 text-white">
              ↔
            </span>
          </div>
          <div className="absolute inset-x-3 top-3 flex justify-between text-xs text-white">
            <span className="rounded bg-black/60 px-2 py-1">{gt("Original")}</span>
            <span className="rounded bg-black/60 px-2 py-1">{gt("Color grading")}</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={split}
            aria-label={gt("Compare with original")}
            onChange={(e) => setSplit(e.currentTarget.valueAsNumber)}
            className="absolute size-full cursor-ew-resize opacity-0 focus-visible:bottom-0 focus-visible:h-5 focus-visible:opacity-100"
          />
        </>
      ) : null}
    </div>
  );
}
