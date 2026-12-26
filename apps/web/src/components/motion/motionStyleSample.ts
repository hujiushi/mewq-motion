import type { Shot } from "./motionReference";

type RGB = [number, number, number];

function dominant(colors: RGB[]) {
  const bins = new Map<number, { weight: number; color: RGB }>();
  let best;
  for (const color of colors) {
    const [r, g, b] = color;
    const high = Math.max(...color);
    const chroma = high - Math.min(...color);
    if (high < 45 || chroma < 24) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) ?? { weight: 0, color };
    bin.weight += chroma;
    bins.set(key, bin);
    if (!best || bin.weight > best.weight) best = bin;
  }
  return best?.color;
}

function palette(color: RGB) {
  const hex = (channels: number[]) =>
    "#" + channels.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const [r, g, b] = color;
  const brightness = 0.213 * r + 0.715 * g + 0.072 * b;
  const lift = Math.max(0, (145 - brightness) / (255 - brightness));
  return {
    accent: hex(color.map((v) => v + (255 - v) * lift)),
    background: hex(color.map((v) => 9 + v * 0.08)),
  };
}

// Bound decoded dimensions before allocating a bitmap, even for tiny compressed files.
function smallJpeg(url: string) {
  const prefix = "data:image/jpeg;base64,";
  if (url.length > 65536 || !url.startsWith(prefix)) return;
  const data = url.slice(prefix.length);
  if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return;
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return;
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1]!;
    const size = view.getUint16(i + 2);
    if (size < 2 || i + 2 + size > bytes.length) return;
    if (marker === 0xc0 || marker === 0xc2) {
      const height = view.getUint16(i + 5);
      const width = view.getUint16(i + 7);
      if (size >= 11 && height && width && Math.max(height, width) <= 320) {
        return new Blob([bytes], { type: "image/jpeg" });
      }
      return;
    }
    if (marker !== 0xdb && marker !== 0xc4 && marker !== 0xfe && (marker < 0xe0 || marker > 0xef))
      return;
    i += size + 2;
  }
}

async function frameColor(url: string, signal: AbortSignal) {
  try {
    const blob = smallJpeg(url);
    if (!blob) return;
    const bitmap = await createImageBitmap(blob);
    try {
      signal.throwIfAborted();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 24;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0, 24, 24);
      const pixels = ctx.getImageData(0, 0, 24, 24).data;
      const colors: RGB[] = [];
      for (let i = 0; i < pixels.length; i += 4) {
        colors.push([pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]);
      }
      return dominant(colors);
    } finally {
      bitmap.close();
    }
  } catch {
    signal.throwIfAborted();
    return;
  }
}

export async function sampleReferenceStyle(
  rows: readonly Shot[],
  signal: AbortSignal,
): Promise<{ accent: string; background: string; pace: "calm" | "steady" | "fast" }> {
  signal.throwIfAborted();
  const selected = rows.filter(
    ({ selected, start, end }) => selected && start >= 0 && end > start && Number.isFinite(end),
  );
  const durations = selected.map(({ start, end }) => end - start).sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median =
    durations.length % 2
      ? durations[mid]!
      : (durations[mid - 1] ?? 3) / 2 + (durations[mid] ?? 3) / 2;
  const frames = selected.filter((row) => row.thumbnail);
  const colors: RGB[] = [];
  const count = Math.min(6, frames.length);
  for (let i = 0; i < count; i++) {
    const index = Math.round((i * (frames.length - 1)) / Math.max(1, count - 1));
    const color = await frameColor(frames[index]!.thumbnail!, signal);
    signal.throwIfAborted();
    if (color) colors.push(color);
  }
  if (!colors.length) {
    for (const { note } of selected) {
      const match = /#([\da-f]{6})(?![\da-f])/i.exec(note);
      if (!match) continue;
      const value = parseInt(match[1]!, 16);
      colors.push([value >> 16, (value >> 8) & 255, value & 255]);
    }
  }
  return {
    ...palette(dominant(colors) ?? [86, 211, 236]),
    pace: median < 2 ? "fast" : median >= 5 ? "calm" : "steady",
  };
}
