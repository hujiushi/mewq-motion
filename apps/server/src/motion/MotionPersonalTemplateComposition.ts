import {
  MotionPersonalTemplateCandidate,
  MotionPersonalTemplateValues,
  MOTION_FPS,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { motionArchiveCss, motionArchiveLayers } from "./MotionPersonalTemplateArchive.ts";

const decodeCandidate = Schema.decodeUnknownSync(MotionPersonalTemplateCandidate, {
  onExcessProperty: "error",
});
const decodeValues = Schema.decodeUnknownSync(MotionPersonalTemplateValues, {
  onExcessProperty: "error",
});

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const motion = {
  fade: "opacity: 0",
  rise: "opacity: 0, y: 38",
  slide: "opacity: 0, x: -56",
  scale: "opacity: 0, scale: .92",
  impact: "opacity: 0, scale: 1.06, y: 18",
};
const typeface = { sans: "system-ui,sans-serif", serif: "Georgia,serif", monospace: "monospace" };
const shortText = (text: string, length: number) =>
  text
    .trim()
    .slice(0, length)
    .replace(/[\uD800-\uDBFF]$/u, "");

const normalizeSubject = (text: string) => text.trim().normalize("NFKC").toLowerCase();

export function compileMotionPersonalTemplate(input: unknown, inputValues: unknown = {}) {
  const candidate = decodeCandidate(input);
  const values = decodeValues(inputValues);
  const fields = new Map(candidate.fields.map(({ id, example }) => [id, values[id] ?? example]));
  if (fields.size !== candidate.fields.length)
    throw new Error("An editable field ID may only be used once.");
  if (Object.keys(values).some((id) => !fields.has(id)))
    throw new Error("The starter received an unknown editable field.");
  const sceneIds = new Set(candidate.scenes.map(({ id }) => id));
  if (sceneIds.size !== candidate.scenes.length)
    throw new Error("A scene ID may only be used once.");
  const alternate = candidate.alternate;
  if (Object.keys(alternate?.motifs ?? {}).some((id) => !sceneIds.has(id)))
    throw new Error("The alternate template references an unknown scene.");
  const alternateSubject = alternate && alternate.values[alternate.subjectField];
  const requestedSubject = alternate && values[alternate.subjectField];
  const alternateMotifs =
    alternate &&
    alternateSubject !== undefined &&
    requestedSubject !== undefined &&
    normalizeSubject(requestedSubject) === normalizeSubject(alternateSubject)
      ? alternate.motifs
      : undefined;
  const archive = candidate.treatment === "archive-engraving";
  const referenced = new Set<string>();
  const fill = (value: string) =>
    value.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_, id: string) => {
      const field = fields.get(id);
      if (field === undefined) throw new Error(`Unknown editable field: ${id}.`);
      referenced.add(id);
      return field;
    });

  let frame = 0;
  const scenes = candidate.scenes.map((scene) => {
    const startSeconds = frame / MOTION_FPS;
    const frames = Math.round(scene.seconds * MOTION_FPS);
    frame += frames;
    return {
      ...scene,
      title: fill(scene.title),
      caption: fill(scene.caption),
      seconds: frames / MOTION_FPS,
      startSeconds,
      endSeconds: frame / MOTION_FPS,
    };
  });
  if (referenced.size !== fields.size)
    throw new Error(
      "Use every declared editable field as a {{field-id}} in a scene title or caption.",
    );
  const durationSeconds = frame / MOTION_FPS;
  if (durationSeconds > 24) throw new Error("The template sample must be 24 seconds or shorter.");
  const portrait = candidate.ratio === "9:16";
  const [width, height] = portrait ? [1080, 1920] : [1920, 1080];
  const { foreground, background, accent } = candidate.colors;
  const markup = scenes.map(({ id, title, caption, component, motif, startSeconds, seconds }) => {
    const titleSize = Math.min(
      portrait ? 82 : 104,
      Math.max(38, Math.round(650 / Math.sqrt(title.length || 1))),
    );
    const captionSize = archive
      ? Math.min(52, Math.max(14, Math.round(450 / Math.sqrt(caption.length || 1))))
      : Math.min(36, Math.max(22, Math.round(520 / Math.sqrt(caption.length || 1))));
    const contents = archive
      ? `${motionArchiveLayers(id, alternateMotifs?.[id] ?? motif ?? (component === "timeline" ? "route" : "ridge"))}<div class="motif"></div><div class="copy"><h1>${escapeHtml(title)}</h1></div><p class="archive-caption">${escapeHtml(caption)}</p>`
      : `<div class="motif"></div><div class="copy"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(caption)}</p></div>`;
    return `<section id="scene-${id}" class="clip ${component}${archive ? " archive-engraving" : ""}" data-start="${startSeconds}" data-duration="${seconds}" data-track-index="0" style="--title-size:${titleSize}px;--caption-size:${captionSize}px">${contents}</section>`;
  });
  const tweens = scenes.map(({ id, motion: move, startSeconds, seconds }) => {
    const entry = Math.min(move === "impact" ? 0.32 : 0.7, seconds * 0.65);
    const title = `timeline.fromTo("#scene-${id} .copy", { ${motion[move]} }, { opacity: 1, y: 0, x: 0, scale: 1, duration: ${entry}, ease: "power2.out" }, ${startSeconds});`;
    if (!archive) return title;
    const drift = `timeline.fromTo("#scene-${id} .archive-art", { scale: 1.03, x: 9 }, { scale: 1.08, x: -12, duration: ${seconds}, ease: "none" }, ${startSeconds});`;
    const flash =
      move === "impact"
        ? `timeline.fromTo("#scene-${id} .archive-flash", { opacity: .46 }, { opacity: 0, duration: ${Math.min(0.42, seconds * 0.8)}, ease: "power2.out" }, ${startSeconds});`
        : "";
    return [title, drift, flash].join("\n  ");
  });
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}
body{margin:0;background:${background};color:${foreground};font-family:${typeface[candidate.typography ?? "sans"]};--archive-accent:${accent}}
#root{position:relative;width:100%;height:100%;overflow:hidden}
.clip{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;padding:${portrait ? "120px" : "160px"};overflow:hidden;background:${background};isolation:isolate}
.copy{position:relative;max-width:100%;text-align:center;overflow-wrap:anywhere}
h1,p{margin:0}h1{font-size:var(--title-size);line-height:1.05;text-wrap:balance}p{line-height:1.3;font-size:var(--caption-size);margin-top:36px;text-wrap:pretty}
.motif{position:absolute;inset:9%;z-index:-1;border:2px solid ${accent};opacity:.4}
.title .motif{border-radius:100%;inset:13% 23%;opacity:.32}
.split{justify-items:start;padding-inline-end:${portrait ? "150px" : "37%"}}
.split .copy,.timeline .copy{text-align:start}.split .motif{inset:10% 10% 10% ${portrait ? "78%" : "68%"};background:${accent}}
.timeline{justify-items:start;align-content:end}.timeline .motif{inset:34% 13% auto;border-width:0 0 4px}.timeline .motif::after{content:"";position:absolute;right:22%;bottom:-18px;width:32px;height:32px;border-radius:50%;background:${accent}}
.quote .copy{border-inline-start:10px solid ${accent};padding:24px 0 24px 64px;text-align:start}.quote h1{font-family:serif}.quote .motif{border-width:2px 0}
${archive ? motionArchiveCss(portrait) : ""}
</style></head><body>
<main id="root" data-composition-id="main" data-start="0" data-duration="${durationSeconds}" data-width="${width}" data-height="${height}">
${markup.join("\n")}
</main><script src="./mewq-gsap.min.js"></script><script>
  const timeline = gsap.timeline({ paused: true });\n  ${tweens.join("\n  ")}
  window.__timelines ||= {};
  window.__timelines.main = timeline;
</script></body></html>`;
  return {
    candidate,
    html,
    durationSeconds,
    width,
    height,
    storyboard: scenes.map(({ id, title, caption, startSeconds, endSeconds }) => ({
      id,
      title: shortText(title, 60),
      caption: shortText(caption, 220),
      startSeconds,
      endSeconds,
    })),
  };
}
