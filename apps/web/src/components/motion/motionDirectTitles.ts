import type { DirectVideo } from "./motionDirectPlan";

const sans = '"Segoe UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
const serif = 'Georgia, "Songti SC", "Noto Serif CJK SC", SimSun, serif';
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// Keep Chinese punctuation with the preceding character and prefer spaces in Latin text.
export function wrapTitle(value: string, fits: (line: string) => boolean) {
  const lines: string[] = [];
  let line = "";
  for (const part of value.trim().match(/[a-zA-Z0-9’'-]+|./gu) ?? []) {
    if (line && !fits(line + part) && !/^[，。！？、；：,.?!]/u.test(part)) {
      lines.push(line.trimEnd());
      line = "";
    }
    line += line ? part : part.trimStart();
  }
  if (line) lines.push(line);
  return lines;
}

export function createTitles(ctx: CanvasRenderingContext2D, spec: DirectVideo) {
  const { width: w, height: h } = ctx.canvas;
  const portrait = spec.portrait;
  const science = spec.style === "moon" || spec.style === "wave";
  const { look } = spec;
  const accent =
    look?.accent ?? (spec.style === "moon" || spec.style === "drive" ? "#ffd58a" : "#82f6ef");
  const { lines, title } = spec;
  const width = science ? (portrait ? w * 0.84 : w * 0.34) : w * 0.86;
  function typeset(text: string, font: string, size: number, count: number) {
    let rows: string[] = [];
    do {
      ctx.font = font.replace("SIZE", String(size));
      rows = wrapTitle(text, (line) => ctx.measureText(line).width <= width);
      if (rows.length <= count) break;
      size -= 2;
    } while (size > 18);
    return { rows, font: ctx.font, spacing: size * 1.28 };
  }
  const face = look?.typeface === "serif" ? serif : sans;
  const heavy = look?.typeface === "bold";
  const heading = typeset(
    title,
    (heavy ? "900" : "bold") + " SIZEpx " + (!look && science ? serif : face),
    science ? 55 : 72,
    2,
  );
  const body = lines.map((line) =>
    typeset(line, (heavy ? "bold" : "500") + " SIZEpx " + face, science ? 27 : 31, 3),
  );

  return (time: number, progress: number, level: number) => {
    const step = progress * Math.max(1, lines.length);
    const index = Math.min(Math.floor(step), Math.max(0, lines.length - 1));
    const local = step - index;
    const arrive =
      1 - (1 - clamp(local * (look?.pace === "calm" ? 4 : look?.pace === "fast" ? 12 : 8))) ** 3;
    const shift =
      look?.entrance === "fade" ? 0 : (look?.entrance === "pop" ? -18 : 12) * (1 - arrive);
    const caption = body[index];
    const shade = ctx.createLinearGradient(0, h * (science ? 0.61 : 0.55), 0, h);
    shade.addColorStop(0, "rgba(2,5,16,0)");
    shade.addColorStop(1, "rgba(2,5,16,.87)");
    if (portrait || !science) {
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.textBaseline = "middle";
    if (science) {
      const left = w * 0.078;
      const y = h * (portrait ? 0.715 : 0.32);
      const intro = 1 - (1 - clamp(time * 1.8)) ** 3;
      ctx.fillStyle = accent;
      ctx.font = "600 18px " + sans;
      ctx.fillText(
        String(index + 1).padStart(2, "0") + "   /   " + String(lines.length).padStart(2, "0"),
        left,
        y,
      );
      for (let i = 0; i < lines.length; i++) {
        const length = Math.min(58, (width - 105) / lines.length - 7);
        const x = left + 102 + i * (length + 7);
        ctx.globalAlpha = 0.26;
        ctx.fillRect(x, y - 2, length, 3);
        ctx.globalAlpha = 1;
        ctx.fillRect(x, y - 2, length * clamp(step - i), 3);
      }
      ctx.fillStyle = "#f8f5ee";
      ctx.font = heading.font;
      const top = y + 64;
      heading.rows.forEach((line, i) =>
        ctx.fillText(line, left - 14 * (1 - intro), top + i * heading.spacing, width),
      );
      if (caption) {
        ctx.font = caption.font;
        ctx.fillStyle = "#d3e2ee";
        ctx.globalAlpha = 0.26 + 0.74 * arrive;
        const offset = top + (heading.rows.length - 1) * heading.spacing + 71 + shift;
        caption.rows.forEach((line, i) =>
          ctx.fillText(line, left, offset + i * caption.spacing, width),
        );
      }
    } else {
      ctx.textAlign = "center";
      ctx.shadowColor = "#040414";
      ctx.shadowBlur = 12;
      const scale = 1 - 0.57 * clamp((time - 1.4) / 0.7);
      const centerY = h * (portrait ? 0.77 : 0.78);
      ctx.save();
      ctx.translate(w / 2, centerY - (caption ? 22 : 0));
      ctx.scale(scale, scale);
      ctx.font = heading.font;
      ctx.fillStyle = "#fffaf4";
      heading.rows.forEach((line, i) =>
        ctx.fillText(line, 0, (i - (heading.rows.length - 1) / 2) * heading.spacing, width),
      );
      ctx.restore();
      if (caption) {
        ctx.globalAlpha = arrive * clamp((time - 1.85) * 3);
        ctx.font = caption.font;
        ctx.fillStyle = "#fff";
        caption.rows.forEach((line, i) =>
          ctx.fillText(line, w / 2, centerY + 36 + i * caption.spacing + shift * 0.75, width),
        );
      }
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = accent;
      const length = 32 + 42 * level;
      ctx.fillRect((w - length) / 2, h * 0.936, length, 2);
    }
  };
}
