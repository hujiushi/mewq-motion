import {
  motionCaptionReadingHint,
  type PlacedMotionCaption,
} from "@t3tools/shared/motionCaptions";

export function captionReadability(placed: readonly PlacedMotionCaption[]) {
  const rows = new Map<
    string,
    { startMs: number; hint: ReturnType<typeof motionCaptionReadingHint> }
  >();
  for (const item of placed) {
    const previous = rows.get(item.id);
    if (previous?.hint) continue;
    const hint = motionCaptionReadingHint(item);
    if (!previous || hint) rows.set(item.id, { startMs: item.startMs, hint });
  }
  return rows;
}
