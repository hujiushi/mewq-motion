import * as Schema from "effect/Schema";
import {
  DARK_ENGRAVING_KIT_ID,
  HARBOR_LETTERS_KIT_ID,
  HERO_PROFILE_KIT_ID,
  HISTORICAL_TIMELINE_KIT_ID,
  MOTION_FPS,
  MOTION_MIN_SCENE_FRAMES,
  MOTION_PERSONAL_TEMPLATE_FIELD_MAX,
  MotionDeliveryPreferences,
  MotionPersonalTemplateRef,
  SCIENCE_EXPLAINER_KIT_ID,
  type BuiltinStyleKitId,
} from "@t3tools/contracts";

export const HISTORICAL_BEAT_TEMPLATE = "historical-engraving-beat";
export const HISTORICAL_BEAT_ACCENT = "#eab76f";
const templateIds = [
  "hero-profile",
  "historical-timeline",
  "science-explainer",
  "harbor-letters",
  HISTORICAL_BEAT_TEMPLATE,
] as const;
export type MotionTemplateId = (typeof templateIds)[number];

export const MOTION_TEMPLATE_TEXT_MAX = 240;
export const MOTION_TEMPLATE_PROMPT_MAX = 6_000;
export const MOTION_TEMPLATE_SKILL_MAX = 12_000;
export const MOTION_TEMPLATE_MIN_SECONDS = 0.5;
export const MOTION_TEMPLATE_MAX_SECONDS = 300;
const subjectKeys = ["heroName", "eventName", "topic", "place"] as const;
type SubjectField = (typeof subjectKeys)[number];
export type MotionTemplateField = SubjectField | "focus" | "duration" | "ratio" | "accent";
const textField = Schema.String.check(Schema.isMaxLength(MOTION_TEMPLATE_TEXT_MAX));
const aspectRatio = Schema.Literals(["16:9", "9:16"]);
const templateAccent = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/));

export const MotionTemplateRenderSelection = Schema.Struct({
  id: Schema.Literals(templateIds),
  version: Schema.Literal(1),
  aspectRatio,
});
export type MotionTemplateRenderSelection = typeof MotionTemplateRenderSelection.Type;

export const motionTemplateDraftSchema = Schema.Struct({
  firstVideo: Schema.optionalKey(Schema.Literal(true)),
  delivery: Schema.optionalKey(MotionDeliveryPreferences),
  template: Schema.optionalKey(Schema.Literals(templateIds)),
  personalTemplate: Schema.optionalKey(
    Schema.Struct({
      ref: MotionPersonalTemplateRef,
      name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
      values: Schema.optionalKey(
        Schema.Record(
          Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,31}$/)),
          Schema.String.check(Schema.isMaxLength(MOTION_PERSONAL_TEMPLATE_FIELD_MAX)),
        ),
      ),
    }),
  ),
  templatePrompt: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(MOTION_TEMPLATE_PROMPT_MAX)),
  ),
  templateSkill: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(MOTION_TEMPLATE_SKILL_MAX)),
  ),
  workflow: Schema.optionalKey(Schema.Literal("storyboard")),
  fields: Schema.optionalKey(
    Schema.Struct({
      heroName: Schema.optionalKey(textField),
      eventName: Schema.optionalKey(textField),
      topic: Schema.optionalKey(textField),
      place: Schema.optionalKey(textField),
      focus: Schema.optionalKey(textField),
      duration: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(20))),
      ratio: Schema.optionalKey(aspectRatio),
      dualRatio: Schema.optionalKey(Schema.Boolean),
      accent: Schema.optionalKey(templateAccent),
    }),
  ),
  musicAttachmentId: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  ),
  durationMode: Schema.optionalKey(Schema.Literals(["manual", "music"])),
  musicDurationSeconds: Schema.optionalKey(Schema.Number.check(Schema.isFinite())),
  restoreRememberedMusic: Schema.optionalKey(Schema.Boolean),
});
export type MewqMotionDraftOptions = typeof motionTemplateDraftSchema.Type;

export interface MotionTemplate {
  readonly id: MotionTemplateId;
  readonly styleKitId: BuiltinStyleKitId;
  readonly name: string;
  readonly subject: SubjectField;
  readonly defaultSeconds: number;
  readonly recipe: string;
  readonly beats: readonly [opening: string, middle: string, conclusion: string];
  readonly accent: string;
  readonly production?: {
    readonly version: 1;
    readonly skill: string;
  };
}

export const historicalBeatSkill = `---
name: mewq-historical-engraving-beat
description: Use the supplied soundtrack and source-checked history to make an original engraved historical short.
---

# 暗黑版画·历史人物卡点

1. **史实主轴与数字冲击**：以人物经历中的一个关键选择和后果为叙事主轴。用用户资料或可核对的史料确认年代、地名、人物、引语和**具体数字**（如兵力悬殊对比、救援/伤亡规模、关键战果年份），对“以寡敌众”等核心亮点优先用大号对比数字卡与关键词字幕突出。把史书记载、后世演义和合理推演分开，交付时列出所用来源。
2. **音乐结构与张弛节奏**：读实际上传音乐生成的 beats.json，并结合音频能量起伏识别前奏、骤停蓄力与高潮爆发点。重拍承担揭示、切镜、标题、对比卡或一次主要动效，弱拍承担文字、余烬和局部光线等小变化。**高潮重拍段可在单幕内随核心重拍（约每 1.8–2.5 秒/一小节）切入多张新图增强爽感；前奏、转折与蓄力段保持稳健留白，避免每秒碎切导致视觉疲劳。**
3. **史实兵器考据与暗黑版画规范**：为主题准备多张原创暗黑线刻版画图（近黑底、细排线、发光轮廓、高反差、图内无文字）。**生图前必须核验该历史时期与具体战役的真实装备、兵器、服饰和地形，禁止凭印象塞入不符合史实的载具或时代错位元素（如纯步炮丛林战禁止画坦克），并在提示词中明确写出排除项。** 按段落情绪切换金、青、红橙色温，保持连续镜头中的人物面容与服饰一致。画面四角与底部保留暗部留白供标题、战报卡与字幕落位；若缺少生图能力，应说明素材状态，不把占位画面当作完成图。
4. **爆裂粒子、压迫感与阻尼震屏卡点**：复用起稿内基于时间轴确定性驱动的 \`camera-rig\`、\`fx-canvas\`、\`pressure-vignette\`、\`beatRecoil\`、\`sheenSweep\` 与 \`renderEngravingFx\` 组件，构建多层电影级特效（暗红/冷青硝烟迷雾、斜向体积光束、高密带拖尾火星或雨雪、前景景深大光斑与灰烬、重拍弹道火星喷发与外周速度线）。**在强重拍上对带负边距出血缓冲的 \`camera-rig\` 施加短促指数衰减阻尼震屏与微推冲（约 0.25–0.3s 干净回稳），做到拳拳到肉、不露黑边、不持续乱晃；底部字幕保持稳健高对比可读并用强调色标记关键词。** 每次换图结合切镜闪光、极速推冲减速或卡片金属流光扫过。渲染后逐幕抽帧核对重拍前后关键帧，**严禁文字、战报卡或进度条遮挡人物面部与核心主体**，同时排查过曝与空镜。
5. **原配乐无损对齐**：全片用提供的原配乐，不添加音效、不改音量、不循环、不变速或淡入淡出。视频时长对齐原音频至输出帧边界。使用原轨封装能保留编码时直接拷贝，容器不兼容时仅做必要的编码转换。
6. **分镜交付与封面文案**：写出包含镜头起止、所用版画清单、原文案、关键动作、所用节拍和史实依据的分镜表。渲染完整视频并核对素材、配乐和画面后，再发布带连续时间范围的分镜。若需额外制作封面（如 3:4 / 4:3），基于高光画面去除视频角标、UI 按钮与残缺字幕，仅保留简洁有力的人物主副标题；标题与平台文案可采用简短、口语化、突出人物对强敌压迫感与真实数字反差的表达。`;

export const MOTION_TEMPLATES: ReadonlyArray<MotionTemplate> = [
  {
    id: HISTORICAL_BEAT_TEMPLATE,
    styleKitId: DARK_ENGRAVING_KIT_ID,
    name: "Dark Engraving · Historical Beats",
    subject: "heroName",
    defaultSeconds: 30,
    beats: ["opening", "turning-point", "ending"],
    accent: HISTORICAL_BEAT_ACCENT,
    recipe:
      "使用上传的音频作为原配乐，制作这位历史人物的高压迫感热血卡点短视频。画面由多张考据严谨的暗黑发光线刻版画图片（严格贴合史实装备、服饰与地形，高潮重拍段随节拍切换多图但张弛有度不致视觉疲劳）和多层爆裂代码特效组成（带拖尾火星/雨雾、前景景深光斑、体积光束、重拍弹道火花喷发、阻尼震屏卡点与战报数字对比卡）。用极具冲击力的开场凸显人物，按可核实的史料与真实数字设计原创分镜与动效。",
    production: { version: 1, skill: historicalBeatSkill },
  },
  {
    id: "hero-profile",
    styleKitId: HERO_PROFILE_KIT_ID,
    name: "Hero Profile",
    subject: "heroName",
    defaultSeconds: 30,
    beats: ["person-and-period", "turning-point", "legacy"],
    accent: "#e8b47c",
    recipe:
      "Use an archive-documentary visual style: textured paper, high-contrast portrait silhouettes or supplied portraits, and restrained graphic accents. Establish the person and period, animate one turning point with evidence from the brief, and end on the person's documented legacy. Mark uncertain anecdotes as uncertain and avoid inventing names, quotations, dates, or honors.",
  },
  {
    id: "historical-timeline",
    styleKitId: HISTORICAL_TIMELINE_KIT_ID,
    name: "Historical Timeline",
    subject: "eventName",
    defaultSeconds: 40,
    beats: ["before-the-event", "turning-point", "aftermath"],
    accent: "#f6c96c",
    recipe:
      "Use a continuously animated timeline with date labels, archival colors, and a simple locator map when applicable. Describe the context, the turning point, and the outcome. Order points chronologically and keep text and map labels legible.",
  },
  {
    id: "science-explainer",
    styleKitId: SCIENCE_EXPLAINER_KIT_ID,
    name: "Science Explainer",
    subject: "topic",
    defaultSeconds: 25,
    beats: ["question", "mechanism", "everyday-example"],
    accent: "#188d87",
    recipe:
      "Use crisp infographic shapes on a neutral canvas. Start with a question, isolate one mechanism with animated labels and diagram steps, then apply it to a concrete everyday example. Keep visual encodings and units consistent.",
  },
  {
    id: "harbor-letters",
    styleKitId: HARBOR_LETTERS_KIT_ID,
    name: "Harbor Letters",
    subject: "place",
    defaultSeconds: 20,
    beats: ["place-name", "route-or-landmark", "postcard"],
    accent: "#e3b472",
    recipe:
      "Use a warm travel-journal visual style with a map line, paper grain, and named landmarks. Open on the place name, animate a short route or a sequence of landmarks, and close with a postcard-style title.",
  },
];

type BriefErrors = Partial<
  Record<MotionTemplateField | "music" | "musicDuration", "required" | "invalid" | "unavailable">
>;
type Music =
  | { readonly mode: "generate" }
  | {
      readonly mode: "attachment";
      readonly id: string;
      readonly name: string;
    };
type MotionTemplateBrief =
  | { readonly status: "none" }
  | { readonly status: "invalid"; readonly errors: BriefErrors }
  | {
      readonly status: "ready";
      readonly subject: string;
      readonly template: MotionTemplate;
      readonly details: {
        readonly subject: string;
        readonly focus?: string;
        readonly durationSeconds: number;
        readonly durationMode?: "music";
        readonly aspectRatio: "16:9" | "9:16";
        readonly dualRatio?: boolean;
        readonly accent?: string;
        readonly music: Music;
      };
    };

export function getMotionTemplateBrief(
  selection: MewqMotionDraftOptions | null | undefined,
  attachments: ReadonlyArray<{ readonly id: string; readonly name: string }> = [],
): MotionTemplateBrief {
  const template = MOTION_TEMPLATES.find(({ id }) => id === selection?.template);
  if (!selection || !template) return { status: "none" };
  const errors: BriefErrors = {};
  const rawSubject = selection.fields?.[template.subject] ?? "";
  const subject = rawSubject.trim();
  if (!subject) errors[template.subject] = "required";
  else if (rawSubject.length > MOTION_TEMPLATE_TEXT_MAX) errors[template.subject] = "invalid";

  const music = attachments.find(({ id }) => id === selection.musicAttachmentId);
  if (selection.musicAttachmentId && !music) errors.music = "unavailable";
  const matchMusic = template.production !== undefined || selection.durationMode === "music";
  const rawDuration = selection.fields?.duration ?? "";
  const duration = matchMusic
    ? (selection.musicDurationSeconds ?? Number.NaN)
    : rawDuration === ""
      ? template.defaultSeconds
      : Number(rawDuration);
  if (matchMusic && !music) errors.musicDuration = "required";
  else if (matchMusic && !Number.isFinite(duration)) errors.musicDuration = "unavailable";
  else if (
    (!matchMusic && rawDuration !== "" && !/^\d+(?:\.\d+)?$/.test(rawDuration)) ||
    !Number.isFinite(duration) ||
    duration < MOTION_TEMPLATE_MIN_SECONDS ||
    duration > MOTION_TEMPLATE_MAX_SECONDS
  )
    errors.duration = "invalid";

  const accent = selection.fields?.accent;
  if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) errors.accent = "invalid";
  if (Object.keys(errors).length > 0) return { status: "invalid", errors };

  const focus = selection.fields?.focus?.trim();
  return {
    status: "ready",
    subject,
    template,
    details: {
      subject,
      ...(focus && { focus }),
      durationSeconds: duration,
      ...(matchMusic && { durationMode: "music" as const }),
      aspectRatio: selection.fields?.ratio ?? "16:9",
      ...(selection.fields?.dualRatio && { dualRatio: true }),
      ...(accent && { accent }),
      music: music ? { mode: "attachment", id: music.id, name: music.name } : { mode: "generate" },
    },
  };
}

type ReadyMotionTemplateBrief = Extract<MotionTemplateBrief, { status: "ready" }>;

export function motionTemplateStoryboard(brief: ReadyMotionTemplateBrief) {
  const { template, subject, details } = brief;
  const frames = Math.round(details.durationSeconds * MOTION_FPS);
  const minimum = Math.ceil(frames / (30 * MOTION_FPS));
  const count = Math.max(
    minimum,
    Math.min(template.beats.length, Math.floor(frames / MOTION_MIN_SCENE_FRAMES)),
  );
  const [opening, middle, conclusion] = template.beats;
  const selection: MotionTemplateRenderSelection = {
    id: template.id,
    version: 1,
    aspectRatio: details.aspectRatio,
  };
  return {
    title: Array.from(subject).slice(0, 60).join(""),
    scenes: Array.from({ length: count }, (_, index) => ({
      id:
        index === 0
          ? opening
          : index === count - 1
            ? conclusion
            : count === 3
              ? middle
              : `${middle}-${index}`,
      seconds:
        (Math.floor(((index + 1) * frames) / count) - Math.floor((index * frames) / count)) /
        MOTION_FPS,
      template: selection,
      accent: details.accent ?? template.accent,
    })),
  };
}
