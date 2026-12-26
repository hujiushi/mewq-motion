import {
  MotionDeliveryPreferences,
  MotionVideoTarget,
  OrchestratorMcpFailure,
  type ChatAttachmentId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import {
  HISTORICAL_BEAT_TEMPLATE,
  motionTemplateDraftSchema,
} from "@t3tools/shared/motionTemplates";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { ensureMotionSourceWorkspace } from "../../../motion/MotionSourceWorkspace.ts";
import * as Motion from "../../../motion/MotionService.ts";
import { resolveAttachmentPath } from "../../../attachmentStore.ts";
import { ServerConfig } from "../../../config.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { threadWorkspaceRoot } from "../../../project/threadWorkspaceRoot.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readThread } from "../../threadAccess.ts";
import { MotionToolkit, MotionAnalysisToolkit } from "./tools.ts";

const isMotionVideoTarget = Schema.is(MotionVideoTarget);
const isDeliveryPreferences = Schema.is(MotionDeliveryPreferences);
const isMotionTemplateDraft = Schema.is(motionTemplateDraftSchema);

const readMotionWorkflow = Effect.fn("MotionToolkit.readWorkflow")(function* (
  threadId: ThreadId,
  activeRunId: RunId | null | undefined,
) {
  const visited = new Set<RunId>();
  let runId = activeRunId;
  while (runId && !visited.has(runId)) {
    visited.add(runId);
    const { projection } = yield* readThread(threadId, ["runs", "messages"], {
      runIds: [runId],
      messageRunIds: [runId],
      messageRoles: ["user"],
    });
    const run = projection.runs.find((entry) => entry.id === runId);
    if (!run) break;
    const record = projection.messages
      .findLast(
        (message) =>
          message.runId === runId &&
          message.role === "user" &&
          message.context?.records.some((entry) => entry.kind === "mewq-motion-workflow"),
      )
      ?.context?.records.find((entry) => entry.kind === "mewq-motion-workflow");
    if (record) return record;
    runId =
      run.restartContinuationOfRunId ??
      run.manualContinuationOfRunId ??
      run.usageLimitContinuationOfRunId;
    if (!runId) return undefined;
  }
  return yield* new OrchestratorMcpFailure({
    code: "invalid_request",
    message: "Could not recover the active Motion task. Select the video version and try again.",
  });
});

const workspace = Effect.fn("MotionToolkit.workspace")(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "MewQ Motion");
  const root = yield* threadWorkspaceRoot(thread.threadId);
  if (root === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "Open a local project before using the motion tools.",
    });
  }
  const service = yield* ThreadManagementService;
  const shell = yield* service
    .getThreadShell(thread.threadId)
    .pipe(Effect.orElseSucceed(() => null));
  const record = yield* readMotionWorkflow(thread.threadId, shell?.activeRunId);
  const payload =
    record && "payload" in record && typeof record.payload === "object" && record.payload !== null
      ? record.payload
      : undefined;
  const target =
    payload && "motionVideo" in payload && isMotionVideoTarget(payload.motionVideo)
      ? payload.motionVideo
      : undefined;
  const motion = yield* Motion.MotionService;
  const threadId = target
    ? yield* motion.resolveTarget(root, thread.threadId, target)
    : thread.threadId;
  return { root, threadId, conversationId: thread.threadId, target, payload, motion };
});

const resolveThreadAudioAttachment = Effect.fn("MotionToolkit.resolveThreadAudioAttachment")(
  function* (conversationId: ThreadId, attachmentId: ChatAttachmentId) {
    const { projection } = yield* readThread(conversationId, ["messages"]);
    const audio = projection.messages
      .flatMap((message) => message.attachments)
      .find(
        (attachment) =>
          attachment.id === attachmentId &&
          attachment.type === "file" &&
          attachment.mimeType.startsWith("audio/"),
      );
    const { attachmentsDir } = yield* ServerConfig;
    const path = audio && resolveAttachmentPath({ attachmentsDir, attachment: audio });
    if (!audio || !path) {
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Attach the original soundtrack to the current thread first.",
      });
    }
    return { path, fileName: audio.name };
  },
);

export const analysisLayer = McpToolAccess.toLayer(MotionAnalysisToolkit, {
  mewq_motion_analyze_edit: McpToolAccess.readsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) => motion.analyzeEdit(root, threadId, input)),
    ),
  ),
});

export const layer = McpToolAccess.toLayer(MotionToolkit, {
  mewq_motion_inspect_edit: McpToolAccess.readsAsCaller(({ expectedTimelineId }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.inspectEdit(root, threadId, expectedTimelineId),
      ),
    ),
  ),
  mewq_motion_propose_edit: McpToolAccess.actsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) => motion.proposeEdit(root, threadId, input)),
    ),
  ),
  mewq_motion_update_delivery: McpToolAccess.actsAsCaller(({ kind, part, candidate }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion
          .rewriteDelivery(root, threadId, kind, part, candidate)
          .pipe(Effect.map((job) => ({ job }))),
      ),
    ),
  ),
  mewq_motion_inspect_style_kit: McpToolAccess.readsAsCaller(({ kitId, version }) =>
    workspace().pipe(
      Effect.flatMap(({ motion }) => motion.inspectStyleKit(kitId, version)),
    ),
  ),
  mewq_motion_analyze_beats: McpToolAccess.readsAsCaller(({ attachmentId, audioPath }) =>
    Effect.gen(function* () {
      const { root, threadId, conversationId, motion } = yield* workspace();
      if (attachmentId) {
        const audio = yield* resolveThreadAudioAttachment(conversationId, attachmentId);
        return yield* motion.analyzeBeats(root, threadId, {
          path: audio.path,
          fileName: audio.fileName,
          projectRelative: false,
        });
      }
      if (audioPath) {
        return yield* motion.analyzeBeats(root, threadId, {
          path: audioPath,
          fileName: audioPath.split(/[\\/]/).at(-1) ?? audioPath,
          projectRelative: true,
        });
      }
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Provide either attachmentId or audioPath to analyze soundtrack beats.",
      });
    }),
  ),
  mewq_motion_render_episode: McpToolAccess.actsAsCaller(
    ({ episode, attachmentId, audioPath, expectedAudioHash }) =>
      Effect.gen(function* () {
        const { root, threadId, conversationId, motion } = yield* workspace();
        let audio:
          | { readonly path: string; readonly fileName: string; readonly projectRelative?: boolean }
          | undefined;
        if (attachmentId) {
          const attached = yield* resolveThreadAudioAttachment(conversationId, attachmentId);
          audio = { path: attached.path, fileName: attached.fileName, projectRelative: false };
        } else if (audioPath) {
          audio = {
            path: audioPath,
            fileName: audioPath.split(/[\\/]/).at(-1) ?? audioPath,
            projectRelative: true,
          };
        }
        return yield* motion.renderStyleKitEpisode(root, threadId, {
          episode,
          ...(audio ? { audio } : {}),
          ...(expectedAudioHash ? { expectedAudioHash } : {}),
        });
      }),
  ),
  mewq_motion_qa_verify: McpToolAccess.readsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) => motion.verifyStyleQa(root, threadId, input)),
    ),
  ),
  mewq_motion_render_cover: McpToolAccess.actsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.renderStyleKitCover(root, threadId, input),
      ),
    ),
  ),
  mewq_motion_export_bundle: McpToolAccess.actsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) => motion.exportNleBundle(root, threadId, input)),
    ),
  ),
  mewq_motion_prepare_engraving: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { root, threadId, conversationId, motion, payload } = yield* workspace();
      const audio = yield* resolveThreadAudioAttachment(conversationId, input.attachmentId);
      return yield* motion.prepareEngraving(
        root,
        threadId,
        audio.path,
        audio.fileName,
        input.title,
        input.aspectRatio,
        input.skill?.trim() || undefined,
        isMotionTemplateDraft(payload) && payload.template === HISTORICAL_BEAT_TEMPLATE
          ? payload.fields?.accent
          : undefined,
      );
    }),
  ),
  mewq_motion_render_engraving: McpToolAccess.actsAsCaller(({ takeId }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.renderEngraving(root, threadId, takeId),
      ),
    ),
  ),
  mewq_motion_project: McpToolAccess.actsAsCaller(({ sceneId }) =>
    Effect.gen(function* () {
      const { root, threadId, motion } = yield* workspace();
      const project = yield* motion.read(root, threadId).pipe(
        Effect.catchIf(
          (error) =>
            sceneId === undefined &&
            error.message === "Create a motion storyboard before rendering.",
          () => Effect.succeed({ title: "", scenes: [] }),
        ),
      );
      const paths = yield* Effect.tryPromise({
        try: () => ensureMotionSourceWorkspace(root, threadId),
        catch: () =>
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message: "Cannot prepare Motion source paths. Check directory permissions and links.",
          }),
      });
      return {
        ...project,
        ...paths,
        scenes:
          sceneId === undefined
            ? project.scenes
            : project.scenes.filter((scene) => scene.id === sceneId),
      };
    }),
  ),
  mewq_motion_create: McpToolAccess.actsAsCaller(({ storyboard, expectedRevisionId }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.create(root, storyboard, threadId, expectedRevisionId),
      ),
    ),
  ),
  mewq_motion_render: McpToolAccess.actsAsCaller(({ sceneId, expectedRevisionId }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.render(root, sceneId, threadId, expectedRevisionId),
      ),
    ),
  ),
  mewq_motion_publish: McpToolAccess.actsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion, payload }) => {
        const template =
          payload &&
          "personalTemplate" in payload &&
          typeof payload.personalTemplate === "object" &&
          payload.personalTemplate !== null &&
          "name" in payload.personalTemplate &&
          typeof payload.personalTemplate.name === "string"
            ? payload.personalTemplate.name
            : payload && "template" in payload && typeof payload.template === "string"
              ? payload.template
              : undefined;
        const preferences =
          template && payload && "delivery" in payload && isDeliveryPreferences(payload.delivery)
            ? payload.delivery
            : undefined;
        return motion.publish(root, input, threadId, input.expectedRevisionId, {
          ...(template && { template }),
          ...(preferences && { preferences }),
          ...(preferences && input.delivery && { candidate: input.delivery }),
        });
      }),
    ),
  ),
  mewq_motion_replace: McpToolAccess.actsAsCaller((input) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.replace(root, input, threadId, input.expectedRevisionId),
      ),
    ),
  ),
  mewq_motion_export: McpToolAccess.actsAsCaller(({ cut, expectedRevisionId }) =>
    workspace().pipe(
      Effect.flatMap(({ root, threadId, motion }) =>
        motion.exportVideo(root, cut, threadId, expectedRevisionId),
      ),
    ),
  ),
});
