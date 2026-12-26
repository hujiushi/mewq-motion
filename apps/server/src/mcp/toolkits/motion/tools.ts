import {
  ChatAttachmentId,
  MOTION_COVER_RATIOS,
  MotionDeliveryCandidate,
  MotionDeliveryJob,
  MotionDeliveryPart,
  MotionDeliverySourceKind,
  MotionEntitlementState,
  MotionEpisodeFocalBox,
  MotionEpisodeSpec,
  MotionNleExportFormat,
  MotionNleExportResult,
  MotionStyleKitManifest,
  MotionStyleQaReport,
  MotionWorkflow,
  MotionEditOperations,
  MotionEditProposal,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import {
  MOTION_TEMPLATE_SKILL_MAX,
  MotionTemplateRenderSelection,
} from "@t3tools/shared/motionTemplates";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as Motion from "../../../motion/MotionService.ts";
import { ServerConfig } from "../../../config.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Project from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagement.ThreadManagementService,
    Project.ProjectService,
    Motion.MotionService,
  ],
};

const scene = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  caption: Schema.String,
  seconds: Schema.Number,
  accent: Schema.optionalKey(Schema.String),
  focusX: Schema.optionalKey(Schema.Number),
  template: Schema.optionalKey(MotionTemplateRenderSelection),
});

const cut = Schema.Struct({
  sceneId: Schema.String,
  inSeconds: Schema.optionalKey(Schema.Number),
  outSeconds: Schema.optionalKey(Schema.Number),
  brightness: Schema.optionalKey(Schema.Number),
  saturation: Schema.optionalKey(Schema.Number),
});

const renderedScene = Schema.Struct({
  ...scene.fields,
  rendered: Schema.Boolean,
  relativePath: Schema.optionalKey(Schema.String),
  thumbnailPath: Schema.optionalKey(Schema.String),
  startFrame: Schema.optionalKey(Schema.Number),
});
const project = Schema.Struct({
  title: Schema.String,
  scenes: Schema.Array(renderedScene),
  outputPath: Schema.optionalKey(Schema.String),
  masterPath: Schema.optionalKey(Schema.String),
  masterFrames: Schema.optionalKey(Schema.Number),
  batch: Schema.optionalKey(
    Schema.Struct({ id: Schema.String, candidates: Schema.Array(renderedScene) }),
  ),
  source: Schema.optionalKey(Schema.Literal("published")),
  orientation: Schema.optionalKey(Schema.Literals(["landscape", "portrait"])),
  workflow: Schema.optionalKey(MotionWorkflow),
  cut: Schema.optionalKey(Schema.Array(cut)),
});

const enabledWhen = McpInvocationContext.hiddenFromOutsideClients;
const expectedRevisionId = Schema.optionalKey(
  Schema.String.annotate({
    description:
      "The workflow.revisionId read from mewq_motion_project when starting this creative task. Required after returning to creation.",
  }),
);

export const MotionAnalysisTool = Tool.make("mewq_motion_analyze_edit", {
  ...shared,
  failureMode: "error",
  description:
    "Analyze the saved approved edit after mewq_motion_inspect_edit. Use frames only for a user-requested visual review or grade: returns a JPEG contact sheet in chronological row order plus per-clip luma/RGB (0?255), saturation, shadow and highlight percentages. Optional frames are zero-based output frames, not source frames. Use beats for timeline hitFrames and suggestedTrims against independent music only. Mix hits can include speech. Quality checks the rendered preview for black, freeze and silence ranges in seconds plus loudness. These are review hints: preserve intentional pauses. Stage safe changes with mewq_motion_propose_edit using the same baseToken. Never automatically remove a flagged range.",
  parameters: Schema.Struct({
    baseToken: Schema.String,
    mode: Schema.Literals(["frames", "beats", "quality"]),
    frames: Schema.optionalKey(
      Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8999 }))).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(6),
      ),
    ),
  }),
  success: Schema.Struct({
    report: Schema.Unknown,
    screenshot: Schema.optionalKey(
      Schema.Struct({ mimeType: Schema.Literal("image/jpeg"), data: Schema.String }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, enabledWhen);
export const MotionAnalysisToolkit = Toolkit.make(MotionAnalysisTool);

export const MotionToolkit = Toolkit.make(
  Tool.make("mewq_motion_inspect_edit", {
    ...shared,
    description:
      "Read the active approved MewQ edit before proposing post-production changes. Returns baseToken, fps and saved timeline with exact video, audio and caption IDs. Video inFrame is inclusive and outFrame exclusive within each source clip. The playhead is on the assembled timeline.",
    parameters: Schema.Struct({
      expectedTimelineId: Schema.optionalKey(
        Schema.String.annotate({
          description: "Pass timelineId from the editor request to guard against switching edits.",
        }),
      ),
    }),
    success: Schema.Struct({
      baseToken: Schema.String,
      fps: Schema.Number,
      timeline: Schema.Unknown,
    }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_propose_edit", {
    ...shared,
    description:
      "Stage one reviewable post-production preview for the active MewQ video using the baseToken from mewq_motion_inspect_edit. Send all changes together in order, using exact clip IDs. Replace the previous pending preview only. Never apply, export or overwrite the current cut. Summarize changes in the user's language and ask them to review in the editor. On conflict, inspect again before adjusting the plan.",
    parameters: Schema.Struct({
      baseToken: Schema.String,
      summary: MotionEditProposal.fields.summary,
      operations: MotionEditOperations,
    }),
    success: Schema.Struct({ proposalId: Schema.String, summary: Schema.String }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_update_delivery", {
    ...shared,
    description:
      "Update one selected publishing extra for this run's existing Motion video. Use image to replace only the cover background, layout to reposition existing cover content, or copy to rewrite title, summary and platform copy. Supply a project-relative image only if the current provider has an authorized image-generation tool. Leave imagePath absent to use a video frame.",
    parameters: Schema.Struct({
      kind: MotionDeliverySourceKind,
      part: MotionDeliveryPart,
      candidate: MotionDeliveryCandidate,
    }),
    success: Schema.Struct({ job: Schema.NullOr(MotionDeliveryJob) }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_inspect_style_kit", {
    ...shared,
    description:
      "Inspect a built-in or imported executable Motion Style Kit manifest (dark-engraving-beat, hero-profile, historical-timeline, science-explainer, harbor-letters, or imported .mewqkit packs). Returns locked safe zones, emotion palettes, archetypes with text budgets, L2 customSlot policy, L4 masterGrade, FX modes, transitions, visual baseline metrics, imagePromptContract, entitlement status, and font-lock readiness.",
    parameters: Schema.Struct({
      kitId: Schema.optionalKey(Schema.String),
      version: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 }))),
    }),
    success: Schema.Struct({
      kit: MotionStyleKitManifest,
      tier: Schema.optionalKey(Schema.String),
      source: Schema.optionalKey(Schema.String),
      entitled: Schema.optionalKey(Schema.Boolean),
      entitlement: Schema.optionalKey(MotionEntitlementState),
      availableKits: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          version: Schema.Int,
          name: Schema.String,
          freedom: Schema.String,
          visualTheme: Schema.optionalKey(Schema.String),
          tier: Schema.optionalKey(Schema.String),
          source: Schema.optionalKey(Schema.String),
          entitled: Schema.optionalKey(Schema.Boolean),
          ratios: Schema.Array(Schema.String),
        }),
      ),
      lockedFonts: Schema.Struct({
        display: Schema.Boolean,
        body: Schema.Boolean,
        mono: Schema.Boolean,
      }),
    }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_analyze_beats", {
    ...shared,
    dependencies: [...shared.dependencies, ServerConfig],
    description:
      "Extract frame-aligned strong hits, soft cues, duration, and SHA-256 audioHash from an uploaded audio attachment or project-relative audio file before authoring an episode spec.",
    parameters: Schema.Struct({
      attachmentId: Schema.optionalKey(ChatAttachmentId),
      audioPath: Schema.optionalKey(Schema.String),
    }),
    success: Schema.Struct({
      audioHash: Schema.String,
      fileName: Schema.String,
      durationSeconds: Schema.Number,
      fps: Schema.Int,
      hits: Schema.Array(Schema.Number),
      soft: Schema.Array(Schema.Number),
      strongBeats: Schema.Int,
      softBeats: Schema.Int,
      suggestedBpm: Schema.optionalKey(Schema.Int),
    }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_render_episode", {
    ...shared,
    dependencies: [...shared.dependencies, ServerConfig],
    description:
      "Deterministically compile and render a structured MotionEpisodeSpec against its Style Kit (including L2 sanitized customSlot SVG, L4 master MotionGrade look, same-token cover.html/cover.png, optional companionRatio for dual-ratio 16:9+9:16 delivery, and 4-layer Style QA gate). Stops before rendering if Gate 1 or Gate 2 reports a blocking issue so you can self-heal directly from qaReport.",
    parameters: Schema.Struct({
      episode: MotionEpisodeSpec,
      attachmentId: Schema.optionalKey(ChatAttachmentId),
      audioPath: Schema.optionalKey(Schema.String),
      expectedAudioHash: Schema.optionalKey(Schema.String),
    }),
    success: Schema.Struct({
      passed: Schema.Boolean,
      takeId: Schema.optionalKey(Schema.String),
      directory: Schema.optionalKey(Schema.String),
      videoPath: Schema.optionalKey(Schema.String),
      previewFramePath: Schema.optionalKey(Schema.String),
      coverPath: Schema.optionalKey(Schema.String),
      coverHtmlPath: Schema.optionalKey(Schema.String),
      masterGradeApplied: Schema.optionalKey(Schema.Boolean),
      storyboard: Schema.Struct({
        title: Schema.String,
        scenes: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            title: Schema.String,
            caption: Schema.String,
            startSeconds: Schema.Number,
            endSeconds: Schema.Number,
          }),
        ),
      }),
      qaReport: MotionStyleQaReport,
      companionRender: Schema.optionalKey(
        Schema.Struct({
          ratio: Schema.Literals(["16:9", "9:16"]),
          passed: Schema.Boolean,
          takeId: Schema.optionalKey(Schema.String),
          directory: Schema.optionalKey(Schema.String),
          videoPath: Schema.optionalKey(Schema.String),
          previewFramePath: Schema.optionalKey(Schema.String),
          coverPath: Schema.optionalKey(Schema.String),
          qaReport: MotionStyleQaReport,
        }),
      ),
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_render_cover", {
    ...shared,
    description:
      "Render a same-token Style Kit cover (cover.html + verified lossless PNG) at 16:9, 9:16, 3:4, or 1:1 using the exact kit typography, palette, ornaments, and focal-box framing.",
    parameters: Schema.Struct({
      kitId: Schema.String,
      kitVersion: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 }))),
      title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      subtitle: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(180))),
      kicker: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(48))),
      ratio: Schema.Literals(MOTION_COVER_RATIOS),
      paletteId: Schema.optionalKey(Schema.String),
      accent: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i))),
      imagePath: Schema.optionalKey(Schema.String),
      focalBox: Schema.optionalKey(MotionEpisodeFocalBox),
      layout: Schema.optionalKey(Schema.Literals(["bottom", "center"])),
    }),
    success: Schema.Struct({
      kitId: Schema.String,
      kitVersion: Schema.Int,
      ratio: Schema.Literals(MOTION_COVER_RATIOS),
      width: Schema.Int,
      height: Schema.Int,
      pngPath: Schema.String,
      htmlPath: Schema.String,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_export_bundle", {
    ...shared,
    description:
      "Export a creator delivery bundle for Jianying / CapCut (draft_content.json + draft_meta_info.json), Premiere Pro / DaVinci Resolve (FCP7 premiere.xml), SRT subtitles, MP4, and cover PNG.",
    parameters: Schema.Struct({
      format: MotionNleExportFormat,
      title: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(124))),
      includeCover: Schema.optionalKey(Schema.Boolean),
    }),
    success: MotionNleExportResult,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_qa_verify", {
    ...shared,
    description:
      "Run the 4-layer Style QA gate against an existing Style Kit takeId or explicit episode/htmlPath/videoPath and return a structured MotionStyleQaReport with sceneId, selector, and fixHint for every issue.",
    parameters: Schema.Struct({
      takeId: Schema.optionalKey(Schema.String),
      episode: Schema.optionalKey(MotionEpisodeSpec),
      videoPath: Schema.optionalKey(Schema.String),
      htmlPath: Schema.optionalKey(Schema.String),
    }),
    success: MotionStyleQaReport,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_prepare_engraving", {
    ...shared,
    dependencies: [...shared.dependencies, ServerConfig],
    description:
      "Prepare an editable Dark Engraving HyperFrames project from an original soundtrack attached in this thread. Returns the take ID and project-relative folder with index.html, engraving.css, engraving.js, SKILL.md, storyboard.json, the original track, and measured strong and soft cues in beats.json. Use the selected template's bound Skill in the skill field when customized.",
    parameters: Schema.Struct({
      attachmentId: ChatAttachmentId,
      title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(240)),
      aspectRatio: Schema.Literals(["16:9", "9:16"]),
      skill: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MOTION_TEMPLATE_SKILL_MAX))),
    }),
    success: Schema.Struct({
      takeId: Schema.String,
      directory: Schema.String,
      durationSeconds: Schema.Number,
      strongBeats: Schema.Number,
      softBeats: Schema.Number,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_render_engraving", {
    ...shared,
    description:
      "Render the editable HyperFrames project for this thread's engraving take and mux only its original soundtrack. Returns a new project-relative MP4 and a still image for review. Publish the actual scene ranges separately with mewq_motion_publish after checking the result.",
    parameters: Schema.Struct({ takeId: Schema.String }),
    success: Schema.Struct({
      relativePath: Schema.String,
      previewFramePath: Schema.String,
      audioCopied: Schema.Boolean,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_project", {
    ...shared,
    description:
      "Call before authoring a custom video. Prepare the current conversation and video version's source directory and read its storyboard (empty before creation). Optionally select a scene ID. All three source paths are project-relative. Work inside sourceDirectory, inspect and preserve existing work at sourceEntryPath, and never overwrite the project root index.html. Render to renderPath and pass that full relative path as videoPath to mewq_motion_publish.",
    parameters: Schema.Struct({ sceneId: Schema.optionalKey(Schema.String) }),
    success: Schema.Struct({
      ...project.fields,
      sourceDirectory: Schema.String,
      sourceEntryPath: Schema.String,
      renderPath: Schema.String,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_create", {
    ...shared,
    description:
      "Write a storyboard for the built-in MewQ renderer, or omit storyboard to load its sample. When using a selected template, keep the template id, version, and aspect ratio from the starter scaffold on each scene. For a completed custom video, use mewq_motion_publish instead. On a template revision, preserve the IDs and values of unaffected scenes.",
    parameters: Schema.Struct({
      expectedRevisionId,
      storyboard: Schema.optionalKey(
        Schema.Struct({ title: Schema.String, scenes: Schema.Array(scene) }),
      ),
    }),
    success: project,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_publish", {
    ...shared,
    description:
      "After rendering a custom MP4 inside the current project, publish it to the MewQ storyboard. Choose meaningful scene boundaries from your composition. Supply ordered, contiguous ranges in seconds from zero to the final frame (0.5 to 30 seconds per scene, total up to 300 seconds). MewQ splits and validates the MP4, makes thumbnails, and shows the result in the workbench.",
    parameters: Schema.Struct({
      expectedRevisionId,
      title: Schema.String,
      videoPath: Schema.String,
      delivery: Schema.optionalKey(MotionDeliveryCandidate),
      scenes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          caption: Schema.optionalKey(Schema.String),
          startSeconds: Schema.Number,
          endSeconds: Schema.Number,
        }),
      ),
    }),
    success: project,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_replace", {
    ...shared,
    description:
      "Replace only the specified scene of a published video with a project-relative MP4. Pass batchId to stage a candidate for user review. Pass expectedMasterPath or expectedRelativePath from the current motion project to guard against a concurrent change. Supply title, caption or seconds for the user's requested changes.",
    parameters: Schema.Struct({
      expectedRevisionId,
      sceneId: Schema.String,
      videoPath: Schema.String,
      seconds: Schema.optionalKey(Schema.Number),
      expectedRelativePath: Schema.optionalKey(Schema.String),
      batchId: Schema.optionalKey(Schema.String),
      expectedMasterPath: Schema.optionalKey(Schema.String),
      title: Schema.optionalKey(Schema.String),
      caption: Schema.optionalKey(Schema.String),
    }),
    success: project,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_render", {
    ...shared,
    description:
      "Render one storyboard scene with HyperFrames. Returns its project-relative MP4 path.",
    parameters: Schema.Struct({ sceneId: Schema.String, expectedRevisionId }),
    success: Schema.Struct({
      sceneId: Schema.String,
      relativePath: Schema.String,
      cached: Schema.Boolean,
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_export", {
    ...shared,
    description:
      "Combine rendered MewQ scenes into a local MP4. Use localFilePath to read the result on the Motion host, including when the work folder is outside the project. Pass cut for trim, order, and basic color adjustments.",
    parameters: Schema.Struct({ cut: Schema.optionalKey(Schema.Array(cut)), expectedRevisionId }),
    success: Schema.Struct({
      relativePath: Schema.String,
      sceneCount: Schema.Number,
      localFilePath: Schema.optionalKey(Schema.String),
    }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
);
