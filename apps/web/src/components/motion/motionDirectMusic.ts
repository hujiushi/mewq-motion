type MusicSound = { hit: number; tap: number; level: number; bass: number };

const { sin, cos, PI } = Math;
const tau = PI * 2;

function mix(base: string, tint: string, weight: number) {
  return (
    "#" +
    [1, 3, 5]
      .map((i) => {
        const a = parseInt(base.slice(i, i + 2), 16);
        const b = parseInt(tint.slice(i, i + 2), 16);
        return Math.round(a + (b - a) * weight)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

export function createMusicPainter(
  ctx: CanvasRenderingContext2D,
  style: "pulse" | "drive",
  look?:
    | {
        readonly accent: string;
        readonly background: string;
        readonly pace: "calm" | "steady" | "fast";
      }
    | undefined,
) {
  const speed = look?.pace === "calm" ? 0.75 : look?.pace === "fast" ? 1.3 : 1;
  const night = look ? mix("#030611", look.background, 0.21) : undefined;
  const light = look ? mix(look.accent, "#ffffff", 0.58) : undefined;
  const { width: w, height: h } = ctx.canvas;
  const unit = Math.min(w, h);
  const cx = w / 2;
  const cy = h * 0.42;
  const horizon = h * 0.53;
  let seed = 137;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stars = Array.from({ length: 460 }, () => ({
    x: random() * w,
    y: random() * h,
    size: random() ** 4 * 2 + 0.5,
  }));

  function gradient(top: number, bottom: number, ...colors: string[]) {
    const paint = ctx.createLinearGradient(0, top, 0, bottom);
    colors.forEach((color, i) => paint.addColorStop(i / (colors.length - 1), color));
    return paint;
  }

  function glow(x: number, y: number, radius: number, color: string) {
    const paint = ctx.createRadialGradient(x, y, 0, x, y, radius);
    paint.addColorStop(0, color);
    paint.addColorStop(1, color.slice(0, 7) + "00");
    ctx.fillStyle = paint;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function line(x: number, y: number, endX: number, endY: number, color: string, width: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  }

  const shade = gradient(h * 0.64, h, "#06051a00", "#06051a93", "#040414ed");
  const accent = look ? mix(look.accent, "#ffffff", 0.24) : undefined;
  const tones =
    night && accent
      ? [0.68, 0.42, 0.23, 0.09].map((amount) => mix(night, accent, amount))
      : undefined;
  const ridgeColors = tones ?? ["#bd455a", "#702e60", "#381e50", "#1c123a"];
  const grid = accent ? accent + "55" : "#fc6aca55";
  const lamp = accent ? accent + "c9" : "#ff5554c9";
  const reflection = accent ? accent + "dd" : "#ff237ddd";
  const sky =
    night && accent && light
      ? style === "pulse"
        ? gradient(0, h, night, mix(night, accent, 0.13), night)
        : gradient(0, horizon, night, mix(night, accent, 0.32), accent, light)
      : style === "pulse"
        ? gradient(0, h, "#070720", "#190e39", "#050619")
        : gradient(0, horizon, "#110f39", "#492062", "#ba366e", "#ff704c", "#ffcc70");
  const road =
    night && tones
      ? gradient(horizon, h, ...tones, night)
      : gradient(horizon, h, "#ac405d", "#372048", "#14112e", "#090924");
  const ridges = Array.from({ length: 4 }, (_, layer) =>
    Array.from({ length: 160 }, (_, i) => {
      const x = i / 159;
      const slope = Math.abs(x - 0.5) * 2;
      return (
        horizon -
        h *
          (0.015 +
            slope *
              (0.21 -
                layer * 0.035 +
                0.065 * sin(x * 21 + layer * 4) +
                0.028 * cos(x * 52 + layer) +
                0.033 * random()))
      );
    }),
  );

  function pulse(t: number, p: number, { hit, tap, bass, level }: MusicSound) {
    const bloom = sin(PI * p);
    const radius = unit * (0.208 + 0.043 * bloom + 0.022 * bass + 0.012 * hit);
    ctx.save();
    ctx.translate(cx, cy);
    if (h > w) ctx.scale(1, 1.32);
    ctx.rotate(0.46 * sin(0.37 * t) - 0.19);
    ctx.globalCompositeOperation = "lighter";
    glow(-radius, 0, unit * 0.58, accent ? accent + "60" : "#005c9260");
    glow(radius, 0, unit * 0.54, light ? light + "64" : "#9b186c64");
    const silk = ctx.createLinearGradient(-radius * 1.6, 0, radius * 1.6, 0);
    silk.addColorStop(0, light ?? "#1ccfff");
    silk.addColorStop(0.36, accent ?? "#538aff");
    silk.addColorStop(0.64, look?.accent ?? "#ab67ff");
    silk.addColorStop(1, light ?? "#ff69b9");
    ctx.strokeStyle = silk;
    for (let i = 0; i < 32; i++) {
      const strand = i / 31;
      const phase = strand * 3.9 + t * 0.65;
      ctx.beginPath();
      for (let j = 0; j <= 128; j++) {
        const a = (tau * j) / 128;
        const twist = 3 * a + phase;
        const r =
          radius * (1 + (0.24 + 0.09 * level) * cos(twist) + 0.06 * sin(7 * a - t + strand));
        const z = sin(twist);
        const depth = 1 / (1 - 0.16 * z);
        ctx.lineTo(
          depth * r * cos(a) * (1.22 + 0.22 * bloom),
          depth * (r * sin(a) * (0.76 + 0.16 * cos(t * 0.31)) + radius * 0.32 * z),
        );
      }
      ctx.closePath();
      ctx.globalAlpha = 0.19 + 0.21 * strand + 0.085 * level;
      ctx.lineWidth = i % 8 === 0 ? 1.9 : 0.82;
      ctx.stroke();
      if (i % 8 === 0) {
        ctx.globalAlpha = 0.056 + 0.036 * hit;
        ctx.lineWidth = 12;
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.scale(1, 0.54 + 0.13 * sin(t * 0.22));
    for (let i = 0; i < 300; i++) {
      const a = i * 2.4 + t * (0.14 + (i % 13) * 0.018);
      const r = radius * (0.88 + 2.9 * (i / 300) ** 2 + 0.12 * sin(i + t * 0.4));
      const x = r * cos(a),
        y = r * sin(a) + radius * 0.26 * sin(3 * a + t * 0.55 + i);
      ctx.globalAlpha = (0.23 + 0.28 * (i % 3) + 0.2 * tap) * (1 - i / 430);
      ctx.lineWidth = 0.65 + (i % 4) * 0.36;
      ctx.beginPath();
      ctx.arc(0, y - r * sin(a), r, a - 0.014 - (i % 11) * 0.005, a);
      ctx.stroke();
      if (i % 7 === 0) glow(x, y, 9 + tap * 6, "#afffffad");
    }
    ctx.restore();
  }

  function drive(t: number, p: number, { hit, tap, bass, level }: MusicSound) {
    const sunY = cy - unit * (0.108 - 0.126 * p);
    const r = unit * (0.164 + 0.008 * bass);
    glow(cx, sunY, r * 2.6, accent ? accent + "bf" : "#ff9d48bf");
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, sunY, r, 0, tau);
    ctx.clip();
    ctx.fillStyle = gradient(
      sunY - r,
      sunY + r,
      "#fffed0",
      light ?? "#ffdc55",
      accent ?? "#ff542e",
    );
    for (let i = 0; i < 16; i++) {
      ctx.fillRect(
        cx - r,
        sunY - r + (i * r) / 8,
        r * 2,
        r / 8 + 1 - Math.max(0, i - 6) * r * 0.009,
      );
    }
    ctx.restore();
    for (const [layer, points] of ridges.entries()) {
      ctx.beginPath();
      ctx.moveTo(-50, horizon);
      points.forEach((y, i) =>
        ctx.lineTo(((w + 100) * i) / 159 - 50 + sin(0.09 * t + layer) * (6 + layer * 5), y),
      );
      ctx.lineTo(w + 50, horizon);
      ctx.fillStyle = ridgeColors[layer] ?? "#1c123a";
      ctx.fill();
      ctx.strokeStyle = "#ff916f63";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = road;
    ctx.fillRect(0, horizon, w, h - horizon);
    const span = w * 0.92;
    const rise = h - horizon;
    for (let i = -10; i <= 10; i++) {
      line(cx, horizon, cx + i * span * 0.46, h, grid, 1.4);
    }
    for (let i = 0; i < 42; i++) {
      const d = 1 / (0.6 + (i + 1 - ((t * 3.6) % 1)) * 0.54);
      ctx.fillStyle = accent ? grid : "#ff72bd55";
      ctx.fillRect(0, horizon + d * rise, w, 1 + d * 2);
    }
    ctx.beginPath();
    ctx.moveTo(cx, horizon);
    ctx.lineTo(cx - span, h);
    ctx.lineTo(cx + span, h);
    ctx.fillStyle = road;
    ctx.fill();
    for (const side of [-1, 1]) {
      for (const offset of [0.92, 1, 1.22]) {
        const x = cx + side * span * offset;
        line(cx, horizon, x, h, "#ff207a49", 10 + level * 6);
        line(
          cx,
          horizon,
          x,
          h,
          offset === 1 ? "#fff2bf" : (accent ?? "#ff508c"),
          offset === 1 ? 3 : 1.6,
        );
      }
      for (let i = 0; i < 32; i++) {
        const z = (i + 1 - ((t * 2.4) % 1)) * 0.74;
        const d = 1 / (0.45 + z);
        const far = 1 / (0.74 + z);
        const y = horizon + d * rise;
        const x = cx + side * span * d * 1.12;
        line(
          cx + side * span * far * 0.32,
          horizon + far * rise,
          cx + side * span * d * 0.32,
          y,
          light ?? "#ffd9a6",
          d * 10,
        );
        const top = y - h * 0.41 * d;
        line(x, y, x, top, "#1a1037", d * 15);
        line(x, top, x - side * d * unit * 0.085, top - d * unit * 0.034, "#241238", d * 10);
        line(x, top, x - side * d * unit * 0.085, top - d * unit * 0.034, "#ffefc4", d * 5);
        glow(x, top, d * (62 + tap * 24), lamp);
        glow(x, y, d * (50 + hit * 35), reflection);
      }
    }
    glow(cx, horizon, unit * (0.13 + 0.03 * hit), accent ? accent + "c9" : "#ff985ac9");
  }

  const render = style === "pulse" ? pulse : drive;
  return (time: number, progress: number, sound: MusicSound) => {
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const motionTime = time * speed;
    ctx.fillStyle = light ?? "#e9eeff";
    for (const { x, y, size } of stars) {
      if (style === "drive" && y > h * 0.29) continue;
      ctx.globalAlpha = (0.14 + 0.19 * size) * (style === "drive" ? 1 - y / (h * 0.29) : 1);
      ctx.fillRect((x + motionTime * size * 2) % w, y, size, size);
    }
    ctx.globalAlpha = 1;
    render(motionTime, progress, sound);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  };
}
