import { HISTORICAL_BEAT_ACCENT } from "@t3tools/shared/motionTemplates";

const escape = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function engravingStarterHtml(
  title: string,
  seconds: number,
  ratio: "16:9" | "9:16",
  accent?: string,
) {
  const portrait = ratio === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const color = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : HISTORICAL_BEAT_ACCENT;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="engraving.css">
</head>
<body>
  <main data-composition-id="engraving" data-start="0" data-width="${width}" data-height="${height}" data-duration="${seconds}" class="${portrait ? "portrait" : "landscape"}" style="--accent: ${color}">
    <section id="opening" class="clip" data-start="0" data-duration="${seconds}" data-track-index="0">
      <div id="camera-rig" class="camera-rig">
        <div class="plate-wrap">
          <div class="artwork" aria-hidden="true"></div>
        </div>
        <div class="headline">
          <span class="label">历史人物</span>
          <h1>${escape(title)}</h1>
        </div>
        <div id="cut-flash" class="cut-flash" aria-hidden="true"></div>
        <canvas id="fx-canvas" width="${width}" height="${height}" aria-hidden="true"></canvas>
      </div>
      <div id="pressure-vignette" class="pressure-vignette" aria-hidden="true"></div>
      <div class="beam" aria-hidden="true"></div>
      <div class="subtitles"><p><mark>节拍试跑</mark> · 在这里写入分镜字幕</p></div>
    </section>
  </main>
  <script src="mewq-gsap.min.js"></script>
  <script src="engraving.js" type="module"></script>
</body>
</html>
`;
}

export const engravingStarterCss = `* { box-sizing: border-box; }
body { margin: 0; background: #070606; }
main, .clip { width: 100%; height: 100%; overflow: hidden; position: relative; }
.clip { position: absolute; inset: 0; color: #f7ead4; background: radial-gradient(ellipse at 74% 34%, #2d1a14, #0d0a09 54%, #060607 86%); }
.camera-rig { position: absolute; inset: 0; transform-origin: 50% 48%; will-change: transform, filter; }
.plate-wrap { position: absolute; inset: -6.5%; will-change: transform, filter, clip-path, opacity; }
.artwork { position: absolute; inset: 0; background: repeating-linear-gradient(122deg, transparent 0 6px, color-mix(in srgb, var(--accent) 22%, transparent) 7px 8px), radial-gradient(ellipse at 68% 46%, color-mix(in srgb, var(--accent) 28%, transparent), transparent 56%); }
#fx-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 12; }
.cut-flash { position: absolute; inset: 0; background: radial-gradient(circle at 52% 46%, color-mix(in srgb, var(--accent) 82%, #ffe09a), color-mix(in srgb, var(--accent) 52%, transparent) 55%, transparent); opacity: 0; pointer-events: none; mix-blend-mode: screen; z-index: 11; }
.pressure-vignette { position: absolute; inset: 0; pointer-events: none; z-index: 13; background: radial-gradient(ellipse at 50% 48%, transparent 45%, color-mix(in srgb, var(--accent) 44%, transparent) 85%, color-mix(in srgb, var(--accent) 72%, #070606) 100%); opacity: 0.16; mix-blend-mode: screen; }
.beam { position: absolute; inset: 28px; pointer-events: none; z-index: 14; border: 1.5px solid color-mix(in srgb, var(--accent) 75%, #0b0a09); box-shadow: inset 0 0 110px color-mix(in srgb, var(--accent) 38%, transparent); opacity: 0; }
.has-sheen { overflow: hidden; position: relative; }
.card-sheen { position: absolute; top: -30%; left: -48%; width: 34%; height: 160%; background: linear-gradient(90deg, transparent, rgba(255, 232, 176, 0.32) 45%, rgba(255, 255, 255, 0.56) 52%, transparent); transform: skewX(-24deg); pointer-events: none; z-index: 3; }
.headline { position: absolute; inset: 30% 9% auto; max-width: 78%; z-index: 8; }
.label { color: var(--accent); font: 700 26px system-ui, sans-serif; letter-spacing: .22em; }
h1 { margin: 22px 0 0; font: 800 120px/1.12 serif; overflow-wrap: anywhere; text-shadow: 0 8px 34px rgba(0, 0, 0, .85), 0 0 42px color-mix(in srgb, var(--accent) 48%, transparent); }
.subtitles { position: absolute; inset: auto 0 0; padding: 64px 9% 6.5%; text-align: center; z-index: 20; background: linear-gradient(transparent, rgba(5, 4, 4, .82) 45%, rgba(5, 4, 4, .96)); pointer-events: none; }
.subtitles p { margin: 0; font: 800 56px/1.26 system-ui, sans-serif; -webkit-text-stroke: 8px #0a0807; paint-order: stroke fill; overflow-wrap: anywhere; opacity: 0; }
mark { color: var(--accent); background: transparent; text-decoration: underline; text-decoration-thickness: 4px; text-underline-offset: 11px; }
.portrait .headline { top: 37%; }
.portrait h1 { font-size: 96px; }
.portrait .subtitles { padding-bottom: 13%; }
.portrait .subtitles p { font-size: 48px; }
`;

export const engravingStarterScript = `export function beatPulse(timeline, target, cues, strength, release) {
  for (const seconds of cues) {
    timeline.fromTo(target, { opacity: strength }, { opacity: 0, duration: release, ease: "power2.out", immediateRender: false, overwrite: false }, seconds);
  }
}

export function subtitlePop(timeline, target, seconds, duration) {
  timeline.fromTo(target, { y: 13, opacity: 0 }, { y: 0, opacity: 1, duration, ease: "power2.out", immediateRender: false }, seconds);
}

export function sheenSweep(timeline, target, seconds) {
  timeline.fromTo(target, { left: "-48%" }, { left: "128%", duration: 0.6, ease: "power2.inOut", immediateRender: false }, seconds);
}

// Damped ballistic recoil on heavy hits: settles cleanly within ~0.28s with zero continuous jitter.
export function beatRecoil(t, cues, options = {}) {
  const amp = options.amp ?? 16;
  const rot = options.rot ?? 0.7;
  const zoom = options.zoom ?? 0.024;
  const windowSec = options.windowSec ?? 0.28;
  let x = 0, y = 0, rotation = 0, scale = 1, energy = 0;
  for (let i = 0; i < cues.length; i++) {
    const dt = t - cues[i];
    if (dt >= 0 && dt < windowSec) {
      const env = Math.exp(-13 * dt) * (1 - dt / windowSec);
      const phase = i * 1.37 + 0.4;
      x += Math.sin(dt * 45 + phase) * amp * env;
      y += Math.cos(dt * 54 + phase * 1.6) * amp * 0.8 * env;
      rotation += Math.sin(dt * 39 + phase) * rot * env;
      scale += zoom * Math.exp(-14.5 * dt);
      energy = Math.max(energy, Math.exp(-8.5 * dt));
    }
  }
  return { x, y, rotation, scale, energy };
}

function parseHexRgb(hex) {
  const clean = (hex || "#eab76f").trim().replace("#", "");
  if (clean.length !== 6) return [234, 183, 111];
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function mulberry32(seed) {
  return () => {
    let a = (seed += 0x6d2b79f5);
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(19420419);
const EMBERS = Array.from({ length: 240 }, () => ({
  x0: rand(), y0: rand(), vx: (rand() - 0.28) * 140, vy: -(60 + rand() * 200),
  size: 1.5 + rand() * 3.6, phase: rand() * Math.PI * 2, hot: rand() > 0.38
}));
const BOKEH = Array.from({ length: 28 }, () => ({
  x0: rand(), y0: rand(), vx: (rand() - 0.25) * 190, vy: -(110 + rand() * 220),
  radius: 10 + rand() * 22, phase: rand() * Math.PI * 2
}));
const BURST = Array.from({ length: 42 }, () => ({
  angle: rand() * Math.PI * 2, speed: 340 + rand() * 980, size: 1.8 + rand() * 3.2,
  drag: 2.3 + rand() * 1.6, gravity: 260 + rand() * 320
}));

// Deterministic multi-layer atmospheric & beat-burst Canvas FX synced to timeline.time().
export function renderEngravingFx(ctx, width, height, t, hits, soft, accentHex) {
  const [ar, ag, ab] = parseHexRgb(accentHex);
  const safeBottom = height * 0.84;
  ctx.clearRect(0, 0, width, height);

  let beatEnergy = 0;
  for (const c of hits) {
    const dt = t - c;
    if (dt >= 0 && dt < 0.28) beatEnergy = Math.max(beatEnergy, Math.pow(1 - dt / 0.28, 1.8));
  }
  for (const c of soft) {
    const dt = t - c;
    if (dt >= 0 && dt < 0.18) beatEnergy = Math.max(beatEnergy, 0.42 * Math.pow(1 - dt / 0.18, 2));
  }

  // 1. Sweeping diagonal volumetric light shafts
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const sweep = ((t * 145) % (width + 640)) - 320;
  for (let i = 0; i < 3; i++) {
    const bx = (sweep + i * (width * 0.42)) % (width + 640) - 320;
    const alpha = 0.08 + beatEnergy * 0.12;
    const grad = ctx.createLinearGradient(bx, 0, bx + 240, height);
    grad.addColorStop(0, \`rgba(\${ar}, \${ag}, \${ab}, \${alpha.toFixed(3)})\`);
    grad.addColorStop(1, \`rgba(\${ar}, \${ag}, \${ab}, 0)\`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx, 0); ctx.lineTo(bx + 165, 0); ctx.lineTo(bx - 160, height); ctx.lineTo(bx - 325, height);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 2. Dense velocity-tailed glowing embers
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (const p of EMBERS) {
    const x = (((p.x0 * width + p.vx * t + Math.sin(t * 2.2 + p.phase) * 34) % width) + width) % width;
    const y = (((p.y0 * height + p.vy * t) % height) + height) % height;
    if (y > safeBottom) continue;
    const alpha = Math.min(1, (0.42 + beatEnergy * 0.48) * (0.55 + 0.45 * Math.sin(t * 5 + p.phase)));
    const tail = 0.08 * (1 + beatEnergy * 1.5);
    ctx.strokeStyle = p.hot ? \`rgba(\${ar}, \${ag}, \${ab}, \${(alpha * 0.92).toFixed(3)})\` : \`rgba(255, 206, 118, \${(alpha * 0.85).toFixed(3)})\`;
    ctx.lineWidth = p.size * (0.72 + beatEnergy * 0.35);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - p.vx * tail, y - p.vy * tail); ctx.stroke();
    ctx.fillStyle = \`rgba(255, 246, 224, \${(alpha * 0.9).toFixed(3)})\`;
    ctx.beginPath(); ctx.arc(x, y, p.size * 0.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // 3. Foreground 3D bokeh fire-orbs
  ctx.save();
  for (const b of BOKEH) {
    const x = (((b.x0 * width + b.vx * t) % (width + 120)) + width + 120) % (width + 120) - 60;
    const y = (((b.y0 * height + b.vy * t) % (height + 100)) + height + 100) % (height + 100) - 50;
    if (y > safeBottom - 30) continue;
    const r = b.radius * (1 + beatEnergy * 0.35);
    const a = Math.min(0.75, 0.24 + beatEnergy * 0.36);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, \`rgba(255, 226, 160, \${a.toFixed(3)})\`);
    grad.addColorStop(0.45, \`rgba(\${ar}, \${ag}, \${ab}, \${(a * 0.65).toFixed(3)})\`);
    grad.addColorStop(1, \`rgba(\${ar}, \${ag}, \${ab}, 0)\`);
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // 4. Heavy-beat ballistic spark fountains & shockwave rings
  const cx = width * 0.5, cy = height * 0.45;
  for (let hi = 0; hi < hits.length; hi++) {
    const dt = t - hits[hi];
    if (dt < 0 || dt > 0.68) continue;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    if (dt < 0.44) {
      const p = dt / 0.44;
      const ease = 1 - Math.pow(1 - p, 3);
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${((1 - p) * 0.44).toFixed(3)})\`;
      ctx.lineWidth = 3.2 * (1 - p) + 0.6;
      ctx.beginPath(); ctx.arc(cx, cy, 90 + ease * Math.min(width, height) * 0.68, 0, Math.PI * 2); ctx.stroke();
    }
    const life = 1 - dt / 0.68;
    const fade = Math.pow(life, 1.4);
    for (const sp of BURST) {
      const ang = sp.angle + hi * 1.1;
      const dist = (sp.speed * (1 - Math.exp(-sp.drag * dt))) / sp.drag;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist + 0.5 * sp.gravity * dt * dt;
      if (py > safeBottom) continue;
      const dt0 = Math.max(0, dt - 0.03);
      const d0 = (sp.speed * (1 - Math.exp(-sp.drag * dt0))) / sp.drag;
      ctx.strokeStyle = \`rgba(\${ar}, \${ag}, \${ab}, \${(fade * 0.92).toFixed(3)})\`;
      ctx.lineWidth = sp.size * (0.4 + life * 0.7);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(cx + Math.cos(ang) * d0, cy + Math.sin(ang) * d0 + 0.5 * sp.gravity * dt0 * dt0);
      ctx.stroke();
    }
    ctx.restore();
  }
}

const root = document.querySelector('[data-composition-id="engraving"]');
const duration = Number(root.dataset.duration);
const width = Number(root.dataset.width);
const height = Number(root.dataset.height);
const accent = getComputedStyle(root).getPropertyValue('--accent').trim() || '#eab76f';
const response = await fetch('./beats.json');
if (!response.ok) throw new Error('Could not load beats.json');
const beats = await response.json();
const align = cues => [...new Set(cues.map(seconds => Math.round(seconds * 30) / 30))].filter(seconds => seconds < duration);
const hits = align(beats.hits);
const soft = align(beats.soft).filter(seconds => !hits.includes(seconds));
const rig = document.getElementById('camera-rig');
const vignette = document.getElementById('pressure-vignette');
const canvas = document.getElementById('fx-canvas');
const ctx = canvas?.getContext('2d');

const timeline = gsap.timeline({ paused: true });
timeline.to({}, { duration }, 0);
subtitlePop(timeline, '.headline', 0, Math.min(.24, duration / 4));
const subtitleAt = hits[0] ?? 0;
subtitlePop(timeline, '.subtitles p', subtitleAt, Math.min(.18, duration - subtitleAt));
beatPulse(timeline, '.beam', hits, .78, .18);
beatPulse(timeline, '.beam', soft, .32, .12);

const syncFrame = t => {
  const recoil = beatRecoil(t, hits);
  if (rig) {
    rig.style.transform = \`translate3d(\${recoil.x.toFixed(2)}px, \${recoil.y.toFixed(2)}px, 0) scale(\${recoil.scale.toFixed(4)}) rotate(\${recoil.rotation.toFixed(3)}deg)\`;
    rig.style.filter = recoil.energy > 0.04 ? \`contrast(\${(1 + recoil.energy * 0.16).toFixed(3)}) brightness(\${(1 + recoil.energy * 0.12).toFixed(3)})\` : 'none';
  }
  if (vignette) vignette.style.opacity = String(Math.min(0.92, 0.16 + recoil.energy * 0.58));
  if (ctx) renderEngravingFx(ctx, width, height, t, hits, soft, accent);
};

timeline.eventCallback('onUpdate', () => syncFrame(timeline.time()));
syncFrame(0);
window.__timelines ||= {};
window.__timelines.engraving = timeline;
`;
