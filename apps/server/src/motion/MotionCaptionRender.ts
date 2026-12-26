import { type PlacedMotionCaption } from "@t3tools/shared/motionCaptions";

function assClock(centiseconds: number) {
  const pad = (value: number) => String(Math.floor(value)).padStart(2, "0");
  return `${Math.floor(centiseconds / 360000)}:${pad((centiseconds / 6000) % 60)}:${pad((centiseconds / 100) % 60)}.${pad(centiseconds % 100)}`;
}

export function motionCaptionAss(
  captions: readonly PlacedMotionCaption[],
  width: number,
  height: number,
  font: string,
  color: string,
) {
  const shortSide = Math.min(width, height);
  const size = Math.round(shortSide * 0.043);
  const margin = Math.round(shortSide * 0.08);
  const outline = Math.max(1, Math.round(size / 14));
  const [r, g, b] = color.slice(1).match(/.{2}/g)!;
  const foreground = `&H00${b}${g}${r}`;
  const events = captions.map(({ startMs, endMs, text }) => {
    const start = Math.round(startMs / 10);
    const end = Math.max(start + 1, Math.round(endMs / 10));
    const literal = text
      .replaceAll("\\", "\\\u2060")
      .replaceAll("{", "\\{")
      .replaceAll("}", "\\}")
      .replace(/\r\n?|\n/g, "\\N");
    return `Dialogue: 0,${assClock(start)},${assClock(end)},Caption,,0,0,0,,${literal}`;
  });
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,${font},${size},${foreground},${foreground},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,${outline},0,2,${margin},${margin},${margin},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n");
}
