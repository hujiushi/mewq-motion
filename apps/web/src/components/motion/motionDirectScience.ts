const tau = 2 * Math.PI;
const coral = "#ff876e";

function ramp(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function generator() {
  let seed = 7341;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d")!;
}

function lunarTexture() {
  const c = surface(512, 512);
  const random = generator();
  c.fillStyle = "#e5dece";
  c.fillRect(0, 0, 512, 512);
  for (const size of [8, 16, 32, 64, 128, 256, 512]) {
    const layer = surface(size, size);
    const pixels = layer.createImageData(size, size);
    for (let i = 3; i < pixels.data.length; i += 4) {
      pixels.data[i] = random() * 65;
    }
    layer.putImageData(pixels, 0, 0);
    c.globalAlpha = 0.36;
    c.drawImage(layer.canvas, 0, 0, 512, 512);
  }
  c.globalAlpha = 1;
  for (const [x, y, r] of [
    [176, 146, 83],
    [92, 211, 51],
    [116, 274, 53],
    [305, 141, 42],
    [359, 210, 53],
    [444, 163, 27],
    [392, 288, 36],
    [311, 275, 28],
  ] as const) {
    for (let i = 0; i < 160; i++) {
      const a = random() * tau;
      const d = Math.sqrt(random()) * r;
      c.fillStyle = "#1620310c";
      c.beginPath();
      c.arc(x + d * Math.cos(a), y + d * Math.sin(a), r * random() * 0.46, 0, tau);
      c.fill();
    }
  }
  for (let i = 0; i < 5500; i++) {
    const x = i ? random() * 512 : 212;
    const y = i ? random() * 512 : 414;
    const r = i ? 0.45 + 9 * random() ** 14 : 11;
    if (!i) {
      for (let j = 0; j < 90; j++) {
        const a = random() * tau;
        const d = random() * 220;
        c.strokeStyle = "#fff5da38";
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + d * Math.cos(a), y + d * Math.sin(a));
        c.stroke();
      }
    }
    c.beginPath();
    c.ellipse(
      x,
      y,
      r,
      r * Math.sqrt(Math.max(0.07, 1 - ((x - 256) ** 2 + (y - 256) ** 2) / 65536)),
      Math.atan2(y - 256, x - 256) + Math.PI / 2,
      0,
      tau,
    );
    c.fillStyle = "#29303b4a";
    c.fill();
    c.strokeStyle = "#fff8df78";
    c.stroke();
  }
  const limb = c.createRadialGradient(256, 256, 80, 256, 256, 256);
  limb.addColorStop(0, "#07112500");
  limb.addColorStop(0.85, "#07112515");
  limb.addColorStop(1, "#07112588");
  c.fillStyle = limb;
  c.fillRect(0, 0, 512, 512);
  return c.canvas;
}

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

export function createSciencePainter(
  ctx: CanvasRenderingContext2D,
  style: "moon" | "wave",
  look?:
    | {
        readonly accent: string;
        readonly background: string;
        readonly pace: "calm" | "steady" | "fast";
      }
    | undefined,
) {
  const land = new Path2D("M2 -22L14 -19L19 -9L11 -5L16 1L8 14L4 12L2 3L-6 -1L-3 -10Z");
  const speed = look?.pace === "calm" ? 0.75 : look?.pace === "fast" ? 1.3 : 1;
  const night = look ? mix("#030611", look.background, 0.21) : undefined;
  const light = look ? mix(look.accent, "#ffffff", 0.58) : undefined;
  const gold = light ?? "#ffd994";
  const cyan = look ? mix(look.accent, "#e2ffff", 0.5) : "#77efff";
  const ticks = look ? cyan + "66" : "#75ddff66";
  const bright = light ? mix(light, "#ffffff", 0.65) : "#d1fbff";
  const { width, height } = ctx.canvas;
  const vertical = height > width;
  const x0 = width * (vertical ? 0.5 : 0.67);
  const y0 = height * (vertical ? 0.42 : 0.46);
  const moon = style === "moon" ? lunarTexture() : null;
  const bg = surface(width, height);
  const sky = bg.createRadialGradient(x0, y0 - 70, 0, x0, y0, 650);
  sky.addColorStop(0, look && night ? mix(night, look.accent, 0.17) : moon ? "#193766" : "#07394a");
  sky.addColorStop(0.65, night ?? "#08162c");
  sky.addColorStop(1, night ? mix(night, "#000000", 0.5) : "#040b17");
  bg.fillStyle = sky;
  bg.fillRect(0, 0, width, height);
  const random = generator();
  if (moon) {
    for (let i = 0; i < 780; i++) {
      const x = random() * width;
      const y = random() * height;
      bg.globalAlpha =
        random() ** 3 *
        (vertical ? ramp((880 - y) / 150) * ramp((y - 130) / 120) : ramp((x - 435) / 185));
      bg.fillStyle = i % 5 ? "#cdedff" : gold;
      bg.beginPath();
      bg.arc(x, y, 0.3 + random() ** 5, 0, tau);
      bg.fill();
    }
  }

  function disc(x: number, y: number, r: number, fill: string | CanvasGradient) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function ring(x: number, y: number, r: number, color: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function line(x: number, y: number, u: number, v: number, color: string, weight = 1) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  function arrow(x: number, y: number, dx: number, color: string) {
    const tip = x + dx;
    const back = tip - Math.sign(dx) * 8;
    line(x, y, tip, y, color, 2);
    line(back, y - 5, tip, y, color, 2);
    line(back, y + 5, tip, y, color, 2);
  }

  function astronomy(texture: HTMLCanvasElement, p: number, t: number) {
    const angle = tau * p;
    const cosine = Math.cos(angle);
    const lit = (1 - cosine) / 2;
    ctx.save();
    ctx.translate(0, -103);
    const halo = ctx.createRadialGradient(0, 0, 145, 0, 0, 226);
    halo.addColorStop(0, look ? gold + "38" : "#ffdfa738");
    halo.addColorStop(1, look ? gold + "00" : "#ffe7bb00");
    disc(0, 0, 226, halo);
    ring(0, 0, 166, "#a3d6ff42");
    for (let i = 0; i < 120; i++) {
      ctx.rotate(tau / 120);
      line(0, 170, 0, i % 10 ? 174 : 181, i % 10 ? "#acdbff66" : gold);
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 154, 0, tau);
    ctx.clip();
    ctx.drawImage(texture, -154, -154, 308, 308);
    ctx.fillStyle = "#061633df";
    ctx.fillRect(-155, -155, 310, 310);
    // Orthographic projection of the terminator. Keep the near-side texture fixed.
    const side = p <= 0.5 ? 1 : -1;
    ctx.beginPath();
    ctx.arc(0, 0, 154, -Math.PI / 2, Math.PI / 2, side < 0);
    ctx.ellipse(0, 0, Math.abs(cosine) * 154, 154, 0, Math.PI / 2, -Math.PI / 2, side * cosine > 0);
    ctx.clip();
    ctx.drawImage(texture, -154, -154, 308, 308);
    ctx.strokeStyle = "#06163144";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.restore();
    ring(0, 0, 154, "#e7f2ff66");
    ctx.font = "500 25px monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = gold;
    ctx.fillText(Math.round(lit * 100) + "%", 235, 9);
    line(186, 0, 195, 0, gold);
    ctx.restore();

    ctx.save();
    ctx.translate(0, 193);
    const mx = 94 * cosine;
    const my = -94 * Math.sin(angle);
    for (let i = -2; i <= 2; i++) {
      const y = i * 30;
      line(284, y, -182, y, "#ffdb9226");
      arrow(277 - ((t * speed * 42) % 94), y, -50, gold);
    }
    ring(0, 0, 94, "#b0ddff88");
    for (let i = 0; i < 8; i++) {
      disc(94 * Math.cos((i * tau) / 8), 94 * Math.sin((i * tau) / 8), 2.5, "#a9c5e4");
    }
    ctx.setLineDash([4, 4]);
    line(0, 0, mx, my, cyan, 2);
    ctx.setLineDash([]);
    const ocean = ctx.createRadialGradient(13, -8, 0, 0, 0, 27);
    ocean.addColorStop(0, "#acfffc");
    ocean.addColorStop(0.6, "#2585d8");
    ocean.addColorStop(1, "#0b305e");
    disc(0, 0, 27, ocean);
    ctx.fillStyle = "#7adabb";
    ctx.fill(land);
    for (const [x, y, r] of [
      [0, 0, 27],
      [mx, my, 13],
    ] as const) {
      if (x || y) disc(x, y, r, gold);
      ctx.beginPath();
      ctx.arc(x, y, r, Math.PI / 2, Math.PI * 1.5);
      ctx.fillStyle = "#09172fea";
      ctx.fill();
      ring(x, y, r, "#bdeaffaa");
    }
    ctx.restore();
  }

  function sound(t: number) {
    // Integrate source frequency before applying propagation delay.
    function phase(s: number) {
      const u = Math.min(2, Math.max(0, s - 12));
      return tau * (s + 0.25 * u * u + Math.max(0, s - 14));
    }
    const shift = (x: number) => 13 * Math.sin(phase(t - x / 210));
    const piston = -209 + shift(0);
    const detail = ramp((t - 3.5) / 1.2);
    const trace = ramp((t - 7.5) / 1.2);
    ctx.save();
    ctx.translate(0, -65 * trace);
    for (const y of [-131, 131]) {
      line(-205, y, 300, y, ticks);
      for (let x = -205; x < 300; x += 10) {
        line(x, y, x, y + Math.sign(y) * (x % 50 === -5 || x % 50 === 45 ? 9 : 4), ticks);
      }
    }
    const metal = ctx.createLinearGradient(-305, 0, piston, 0);
    metal.addColorStop(0, "#142f48");
    metal.addColorStop(0.42, "#579cb8");
    metal.addColorStop(0.48, "#173650");
    metal.addColorStop(1, look ? cyan : "#78e8fc");
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.roundRect(-310, -50, 54, 100, 9);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-264, -40);
    ctx.lineTo(piston, -117);
    ctx.lineTo(piston, 117);
    ctx.lineTo(-264, 40);
    ctx.closePath();
    ctx.fill();
    line(piston, -117, piston, 117, coral, 6);
    arrow(-210, -163, 39, coral);
    arrow(-210, -163, -39, coral);
    ctx.globalAlpha = detail;
    arrow(-90, -163, 310, cyan);
    disc(-90 + ((t * 210) % 310), -163, 4, "#ffffff");
    ctx.globalAlpha = 1;
    for (let i = 1; i <= 35; i++) {
      const d = i * 14;
      const x = d - 209 + shift(d);
      const compression = (shift(d - 7) - shift(d + 7)) / 14;
      const intensity = ramp(0.5 + compression);
      ctx.globalAlpha = 0.11 * detail * intensity;
      ctx.fillStyle = cyan;
      ctx.fillRect(x - 7, -125, 14, 250);
      ctx.globalAlpha = 0.52 + 0.48 * intensity;
      for (let j = -7; j <= 7; j++) {
        if (i !== 13 || j) disc(x, j * 16, 2.9, intensity > 0.65 ? bright : cyan);
      }
    }
    ctx.globalAlpha = 1;
    const marker = -27 + shift(182);
    line(-47, 0, -7, 0, coral, 2);
    disc(marker, 0, 7, coral);
    ring(marker, 0, look ? 12 + 1.5 * Math.sin(t * speed * 3) : 12, "#ff977d99");
    ctx.globalAlpha = trace;
    line(-209, 250, 281, 250, "#a1eaff66");
    ctx.setLineDash([4, 6]);
    line(-27, 15, -27, 250 - shift(182) * 4, "#ff957baa");
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let d = 0; d <= 490; d += 2) ctx.lineTo(d - 209, 250 - shift(d) * 4);
    ctx.strokeStyle = cyan;
    ctx.lineWidth = 3;
    ctx.stroke();
    disc(-27, 250 - shift(182) * 4, 6, coral);
    ctx.fillStyle = coral;
    ctx.font = "italic 28px Georgia";
    ctx.fillText("Δx", -275, 259);
    ctx.restore();
  }

  return (progress: number, time: number) => {
    ctx.drawImage(bg.canvas, 0, 0);
    ctx.save();
    ctx.translate(x0, y0);
    if (vertical) ctx.scale(1.06, 1.06);
    if (moon) astronomy(moon, progress, time);
    else sound(time);
    ctx.restore();
  };
}
