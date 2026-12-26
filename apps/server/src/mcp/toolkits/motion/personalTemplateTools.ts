import {
  ChatAttachmentId,
  MotionPersonalTemplateCandidate,
  MotionPersonalTemplateRef,
  MotionPersonalTemplateReference,
  MotionPersonalTemplateRequestId,
  MotionPersonalTemplateSource,
  MotionPersonalTemplateValues,
  MotionPersonalTemplateVersion,
  MotionPersonalTemplateVideoPath,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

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
    ServerConfig,
  ],
};

const enabledWhen = McpInvocationContext.hiddenFromOutsideClients;
const storyboard = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    caption: Schema.String,
    startSeconds: Schema.Number,
    endSeconds: Schema.Number,
  }),
);
const referenceImage = Schema.Struct({
  mimeType: Schema.Literal("image/jpeg"),
  data: Schema.String,
  width: Schema.Int,
  height: Schema.Int,
});

export const MotionPersonalTemplateSourceTool = Tool.make("mewq_motion_inspect_template_source", {
  ...shared,
  failureMode: "error",
  description:
    "Inspect the video selected by the user for personal template extraction. Pass its exact current-thread attachment ID or its trusted Motion video path. Inspect the returned contact sheet, ordered left-to-right and top-to-bottom, before authoring the candidate. Use original sample copy and reusable graphics in the saved template.",
  parameters: Schema.Struct({
    attachmentId: Schema.optionalKey(ChatAttachmentId),
    videoPath: Schema.optionalKey(MotionPersonalTemplateVideoPath),
  }),
  success: Schema.Struct({
    requestId: MotionPersonalTemplateRequestId,
    source: MotionPersonalTemplateSource,
    reference: MotionPersonalTemplateReference,
    sampleIntervalSeconds: Schema.Number,
    screenshot: referenceImage,
  }),
})
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, enabledWhen);
export const MotionPersonalTemplateInspectTool = Tool.make(
  "mewq_motion_inspect_personal_template",
  {
    ...shared,
    failureMode: "error",
    description:
      "Load the exact personal template version the user selected to optimize. Returns its validated editable candidate and a request ID for the optimization. Revise the existing candidate based on the user's feedback; retain stable field and scene IDs whenever they keep the same meaning.",
    parameters: MotionPersonalTemplateRef,
    success: Schema.Struct({
      requestId: MotionPersonalTemplateRequestId,
      template: MotionPersonalTemplateVersion,
      candidate: MotionPersonalTemplateCandidate,
      reference: MotionPersonalTemplateReference,
      screenshot: referenceImage,
    }),
  },
)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, enabledWhen);

export const MotionPersonalTemplateSourceToolkit = Toolkit.make(
  MotionPersonalTemplateSourceTool,
  MotionPersonalTemplateInspectTool,
);
export const MotionPersonalTemplateToolkit = Toolkit.make(
  Tool.make("mewq_motion_save_personal_template", {
    ...shared,
    description:
      "Save a private template after inspecting its source video or selected version in this thread. Use the returned requestId. Supply evidence with two to eight entries, each with the 1-based sample index from reference.sampleTimes, a visible observation, and a reusable style rule. Supply alternate.subjectField as an editable subject field ID and alternate.values with a different meaningful topic and any related fields. For dark engraved archival references, use treatment archive-engraving for etched scenery, framed titles and bottom captions. Use scene motif ridge, river or route to fit the subject. Set alternate.motifs by scene ID when the other topic calls for a different setting. The impact motion adds a short entrance emphasis. Use 0.5-to-8-second scenes totaling at most 24 seconds. Reference every editable field with {{field-id}} in a scene title or caption. Declare reusable materials and licenses, cover guidance, and copy rules. Motion compiles the same template for both subjects and verifies both HyperFrames renders before saving.",
    parameters: Schema.Struct({
      requestId: MotionPersonalTemplateRequestId,
      candidate: MotionPersonalTemplateCandidate,
    }),
    success: MotionPersonalTemplateVersion,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
  Tool.make("mewq_motion_prepare_personal_template", {
    ...shared,
    description:
      "Create a project-relative, editable HyperFrames starter and render a validated MP4 from the exact personal template ID and version selected in the composer. Pass user-supplied field values; fill any remaining fields from the video brief. Review SKILL.md, INSTRUCTIONS.md, and storyboard.json in the returned directory. Adapt it as needed and publish your final video with mewq_motion_publish, using the current Motion revision.",
    parameters: Schema.Struct({
      template: MotionPersonalTemplateRef,
      values: MotionPersonalTemplateValues,
    }),
    success: Schema.Struct({ directory: Schema.String, videoPath: Schema.String, storyboard }),
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, enabledWhen),
);
