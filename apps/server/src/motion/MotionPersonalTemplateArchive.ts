const contourPatches = {
  ridge:
    "polygon(0 90%,8% 64%,20% 48%,29% 63%,46% 19%,60% 57%,69% 33%,82% 58%,91% 43%,100% 67%,100% 100%,0 100%)",
  river:
    "polygon(0 52%,12% 46%,32% 65%,48% 36%,66% 48%,83% 22%,100% 30%,100% 58%,86% 49%,66% 68%,51% 58%,37% 87%,15% 68%,0 76%)",
  route:
    "polygon(0 76%,14% 65%,21% 72%,37% 42%,50% 45%,64% 25%,76% 38%,90% 12%,100% 17%,100% 28%,92% 26%,78% 53%,65% 40%,54% 58%,40% 56%,22% 86%,15% 78%,0 92%)",
} as const;
export type MotionArchiveMotif = keyof typeof contourPatches;

export function motionArchiveLayers(sceneId: string, motif: MotionArchiveMotif) {
  return `<div class="archive-art" aria-hidden="true">
  <div class="archive-landscape archive-landscape-${motif}" style="--archive-contour:${contourPatches[motif]}"></div>
  <div class="archive-illustration" data-mewq-art-slot="${sceneId}"></div>
  <div class="archive-grid"></div><div class="archive-edges"></div><div class="archive-flash"></div>
</div>`;
}

export function motionArchiveCss(portrait: boolean) {
  return `
.clip.archive-engraving{padding:${portrait ? "14% 10% 12%" : "7% 10% 5%"};justify-items:start;align-content:stretch;grid-template-rows:minmax(0,1fr) auto;row-gap:24px}
.archive-engraving .copy{grid-row:1;align-self:center;max-width:${portrait ? "95%" : "65%"};text-align:left;text-shadow:0 6px 32px #000c}
.archive-engraving .copy::before{content:"";display:block;width:84px;height:3px;margin-bottom:26px;background:var(--archive-accent);box-shadow:0 0 16px var(--archive-accent)}
.archive-engraving .copy h1{font-weight:760;letter-spacing:.06em}
.archive-engraving .motif{border-radius:0;inset:16% 11%;background:none;border:1px solid color-mix(in srgb,var(--archive-accent),transparent 70%);opacity:.48}
.archive-engraving.timeline .copy{align-self:end}
.archive-engraving.split .copy{max-width:${portrait ? "90%" : "53%"}}
.archive-engraving.quote .copy{border-inline-start:4px solid var(--archive-accent);padding:0 0 0 36px}
.archive-art,.archive-grid,.archive-edges,.archive-flash{position:absolute;inset:0;pointer-events:none}
.archive-art{z-index:-1;overflow:hidden;background:radial-gradient(ellipse at 72% 56%,color-mix(in srgb,var(--archive-accent),transparent 73%),transparent 57%),linear-gradient(116deg,#0009,transparent 62%,#0008)}
.archive-grid{opacity:.24;background:repeating-linear-gradient(0deg,transparent 0px 31px,color-mix(in srgb,var(--archive-accent),transparent 77%) 31px 32px),repeating-linear-gradient(90deg,transparent 0px 63px,#b8a69c25 63px 64px);mask-image:radial-gradient(ellipse at 70% 52%,black,transparent 73%)}
.archive-landscape{position:absolute;inset:8% -14% -7% 21%;transform-origin:72% 68%;clip-path:var(--archive-contour);background:repeating-linear-gradient(-24deg,transparent 0 4px,color-mix(in srgb,var(--archive-accent),transparent 40%) 4px 5px,transparent 5px 9px),linear-gradient(25deg,#110908,var(--archive-accent) 70%);opacity:.68;filter:drop-shadow(0 0 18px var(--archive-accent))}
.archive-landscape-river{transform:rotate(-9deg) scale(1.08);background:repeating-linear-gradient(-8deg,#160a08 0px 3px,var(--archive-accent) 3px 4px,#25110d 4px 8px)}
.archive-landscape-route{inset:11% -7% 2% 26%;background:repeating-linear-gradient(32deg,transparent 0px 7px,#edbf7c88 7px 9px,transparent 9px 14px),linear-gradient(23deg,#000a,var(--archive-accent));opacity:.86}
.archive-illustration{position:absolute;inset:0 0 0 ${portrait ? "5%" : "28%"};mask-image:linear-gradient(90deg,transparent,black 36%);opacity:.94}
.archive-illustration img{width:100%;height:100%;object-fit:cover;object-position:center}
.archive-edges{inset:4%;border:1px solid color-mix(in srgb,var(--archive-accent),transparent 55%);background:linear-gradient(var(--archive-accent),var(--archive-accent)) left top / 32px 2px no-repeat,linear-gradient(var(--archive-accent),var(--archive-accent)) left top / 2px 32px no-repeat;opacity:.8}
.archive-flash{opacity:0;background:linear-gradient(116deg,transparent 35%,color-mix(in srgb,var(--archive-accent),transparent 48%) 59%,transparent 76%);mix-blend-mode:screen}
.archive-caption{grid-row:2;justify-self:stretch;align-self:end;margin:0;text-align:center;font-weight:780;line-height:1.26;text-shadow:0 2px 5px #000,0 8px 36px #000;letter-spacing:.025em;overflow-wrap:anywhere}
.archive-engraving::after{position:absolute;z-index:-1;inset:78% 0 0;content:"";background:linear-gradient(transparent,#000c)}
`;
}
