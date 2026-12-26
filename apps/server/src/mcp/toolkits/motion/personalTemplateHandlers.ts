import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { resolveAttachmentPath } from "../../../attachmentStore.ts";
import { ServerConfig } from "../../../config.ts";
import {
  inspectMotionPersonalTemplate,
  inspectMotionPersonalTemplateVideo,
  prepareMotionPersonalTemplate,
  readMotionPersonalTemplateRequest,
  saveMotionPersonalTemplate,
} from "../../../motion/MotionPersonalTemplates.ts";
import { motionMediaPath } from "../../../motion/MotionStorage.ts";
import { threadWorkspaceRoot } from "../../../project/threadWorkspaceRoot.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readThread } from "../../threadAccess.ts";
import {
  MotionPersonalTemplateSourceToolkit,
  MotionPersonalTemplateToolkit,
} from "./personalTemplateTools.ts";

const invalidRequest = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const workspace = Effect.fn("MotionPersonalTemplate.workspace")(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(
    scope,
    "Motion personal templates",
  );
  const { stateDir, attachmentsDir } = yield* ServerConfig;
  const root = yield* threadWorkspaceRoot(thread.threadId);
  if (!root) return yield* invalidRequest("Open a local project first.");
  return { root, stateDir, attachmentsDir, threadId: thread.threadId };
});

const operation = <A>(tryOperation: () => Promise<A>) =>
  Effect.tryPromise({
    try: tryOperation,
    catch: (error) =>
      invalidRequest(
        error instanceof Error ? error.message : "The personal template operation failed.",
      ),
  });

export const sourceLayer = McpToolAccess.toLayer(MotionPersonalTemplateSourceToolkit, {
  mewq_motion_inspect_template_source: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { root, stateDir, attachmentsDir, threadId } = yield* workspace();
      if (Boolean(input.videoPath) === Boolean(input.attachmentId))
        return yield* invalidRequest("Pass exactly one video path or attachment ID.");
      const { videoPath } = input;
      if (videoPath) {
        const path = yield* operation(() => motionMediaPath(root, threadId, videoPath, stateDir));
        if (!path)
          return yield* invalidRequest("Choose a rendered video in this Motion conversation.");
        return yield* operation(() =>
          inspectMotionPersonalTemplateVideo(stateDir, threadId, path, "Motion video.mp4"),
        );
      }
      const { projection } = yield* readThread(threadId, ["messages"]);
      const attachment = projection.messages
        .flatMap((message) => message.attachments)
        .find(
          (item) =>
            item.id === input.attachmentId &&
            item.type === "file" &&
            /\.(?:mov|mp4|webm)$/i.test(item.name),
        );
      const path = attachment && resolveAttachmentPath({ attachmentsDir, attachment });
      if (!attachment || !path)
        return yield* invalidRequest("Attach an MP4, MOV or WebM video to this conversation.");
      return yield* operation(() =>
        inspectMotionPersonalTemplateVideo(stateDir, threadId, path, attachment.name),
      );
    }),
  ),
  mewq_motion_inspect_personal_template: McpToolAccess.actsAsCaller((ref) =>
    workspace().pipe(
      Effect.flatMap(({ stateDir, threadId }) =>
        operation(() => inspectMotionPersonalTemplate(stateDir, threadId, ref)),
      ),
    ),
  ),
});

export const layer = McpToolAccess.toLayer(MotionPersonalTemplateToolkit, {
  mewq_motion_save_personal_template: McpToolAccess.actsAsCaller(({ requestId, candidate }) =>
    workspace().pipe(
      Effect.flatMap(({ stateDir, threadId }) =>
        operation(async () => {
          const request = await readMotionPersonalTemplateRequest(stateDir, threadId, requestId);
          return saveMotionPersonalTemplate(stateDir, request, candidate);
        }),
      ),
    ),
  ),
  mewq_motion_prepare_personal_template: McpToolAccess.actsAsCaller(({ template, values }) =>
    workspace().pipe(
      Effect.flatMap(({ root, stateDir }) =>
        operation(() => prepareMotionPersonalTemplate(stateDir, root, template, values)),
      ),
    ),
  ),
});
