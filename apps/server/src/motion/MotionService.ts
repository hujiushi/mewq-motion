import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ServerConfig } from "../config.ts";
import * as Workspace from "./MotionWorkspace.ts";

type Operation<F extends (...args: never[]) => Promise<unknown>> = (
  ...args: Parameters<F>
) => Effect.Effect<Awaited<ReturnType<F>>, OrchestratorMcpFailure>;

export class MotionService extends Context.Service<
  MotionService,
  {
    readonly resolveTarget: Operation<typeof Workspace.requireMotionVideoWorkspace>;
    readonly rewriteDelivery: (
      root: string,
      threadId: string,
      kind: import("@t3tools/contracts").MotionDeliverySourceKind,
      part: import("@t3tools/contracts").MotionDeliveryPart,
      candidate: import("@t3tools/contracts").MotionDeliveryCandidate,
    ) => Effect.Effect<
      import("@t3tools/contracts").MotionDeliveryJob | null,
      OrchestratorMcpFailure
    >;
    readonly analyzeEdit: Operation<typeof Workspace.analyzeMotionEdit>;
    readonly inspectEdit: Operation<typeof Workspace.inspectMotionEdit>;
    readonly proposeEdit: Operation<typeof Workspace.proposeMotionEdit>;
    readonly create: Operation<typeof Workspace.createMotionProject>;
    readonly read: Operation<typeof Workspace.readMotionProject>;
    readonly render: Operation<typeof Workspace.renderMotionScene>;
    readonly publish: (
      root: string,
      input: Workspace.MotionPublication,
      threadId?: string,
      revisionId?: string,
      delivery?: Workspace.MotionPublicationDelivery,
    ) => Effect.Effect<Workspace.MotionProject, OrchestratorMcpFailure>;
    readonly replace: Operation<typeof Workspace.replaceMotionVideoScene>;
    readonly exportVideo: Operation<typeof Workspace.exportMotionVideo>;
    readonly prepareEngraving: Operation<typeof Workspace.prepareMotionEngraving>;
    readonly renderEngraving: Operation<typeof Workspace.renderMotionEngraving>;
    readonly inspectStyleKit: (
      kitId?: string,
      version?: number,
    ) => Effect.Effect<Awaited<ReturnType<typeof Workspace.inspectMotionStyleKit>>, OrchestratorMcpFailure>;
    readonly analyzeBeats: Operation<typeof Workspace.analyzeMotionAudioBeats>;
    readonly renderStyleKitEpisode: (
      projectRoot: string,
      threadId: string,
      input: Parameters<typeof Workspace.renderMotionStyleKitEpisode>[2],
    ) => Effect.Effect<
      Awaited<ReturnType<typeof Workspace.renderMotionStyleKitEpisode>>,
      OrchestratorMcpFailure
    >;
    readonly renderStyleKitCover: (
      projectRoot: string,
      threadId: string,
      input: Parameters<typeof Workspace.renderMotionStyleKitCover>[2],
    ) => Effect.Effect<
      Awaited<ReturnType<typeof Workspace.renderMotionStyleKitCover>>,
      OrchestratorMcpFailure
    >;
    readonly verifyStyleQa: (
      projectRoot: string,
      threadId: string,
      input: Parameters<typeof Workspace.verifyMotionStyleQa>[2],
    ) => Effect.Effect<
      Awaited<ReturnType<typeof Workspace.verifyMotionStyleQa>>,
      OrchestratorMcpFailure
    >;
    readonly exportNleBundle: (
      projectRoot: string,
      threadId: string,
      input: Parameters<typeof Workspace.exportMotionNleProject>[2],
    ) => Effect.Effect<
      Awaited<ReturnType<typeof Workspace.exportMotionNleProject>>,
      OrchestratorMcpFailure
    >;
  }
>()("t3/motion/MotionService") {}

const fromWorkspace = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new OrchestratorMcpFailure({
        code: "orchestration_error",
        message: error instanceof Error ? error.message : "Motion processing failed.",
      }),
  });

export const layer = Layer.effect(
  MotionService,
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig;
    return MotionService.of({
      resolveTarget: Effect.fn("MotionService.resolveTarget")((root, threadId, target) =>
        fromWorkspace(() =>
          Workspace.requireMotionVideoWorkspace(root, threadId, target, stateDir),
        ),
      ),
      rewriteDelivery: Effect.fn("MotionService.rewriteDelivery")(
        (root, threadId, kind, part, candidate) =>
          fromWorkspace(() =>
            Workspace.rewriteVideoDelivery(root, threadId, kind, part, candidate, stateDir),
          ),
      ),
      analyzeEdit: Effect.fn("MotionService.analyzeEdit")((root, threadId, input) =>
        fromWorkspace((signal) =>
          Workspace.analyzeMotionEdit(root, threadId, input, stateDir, signal),
        ),
      ),
      inspectEdit: Effect.fn("MotionService.inspectEdit")((root, threadId, expectedTimelineId) =>
        fromWorkspace(() =>
          Workspace.inspectMotionEdit(root, threadId, expectedTimelineId, stateDir),
        ),
      ),
      proposeEdit: Effect.fn("MotionService.proposeEdit")((root, threadId, input) =>
        fromWorkspace(() => Workspace.proposeMotionEdit(root, threadId, input, stateDir)),
      ),
      create: Effect.fn("MotionService.create")((root, input, threadId, revisionId) =>
        fromWorkspace(() =>
          Workspace.createMotionProject(root, input, threadId, revisionId, stateDir),
        ),
      ),
      read: Effect.fn("MotionService.read")((root, threadId) =>
        fromWorkspace(() => Workspace.readMotionProject(root, threadId, stateDir)),
      ),
      render: Effect.fn("MotionService.render")((root, sceneId, threadId, revisionId) =>
        fromWorkspace(() =>
          Workspace.renderMotionScene(root, sceneId, threadId, revisionId, stateDir),
        ),
      ),
      publish: Effect.fn("MotionService.publish")((root, input, threadId, revisionId, delivery) =>
        fromWorkspace(() =>
          Workspace.publishMotionVideo(root, input, threadId, revisionId, stateDir, delivery),
        ),
      ),
      replace: Effect.fn("MotionService.replace")((root, input, threadId, revisionId) =>
        fromWorkspace(() =>
          Workspace.replaceMotionVideoScene(root, input, threadId, revisionId, stateDir),
        ),
      ),
      exportVideo: Effect.fn("MotionService.exportVideo")((root, cut, threadId, revisionId) =>
        fromWorkspace(() => Workspace.exportMotionVideo(root, cut, threadId, revisionId, stateDir)),
      ),
      prepareEngraving: Effect.fn("MotionService.prepareEngraving")((...args) =>
        fromWorkspace(() => Workspace.prepareMotionEngraving(...args)),
      ),
      renderEngraving: Effect.fn("MotionService.renderEngraving")((...args) =>
        fromWorkspace(() => Workspace.renderMotionEngraving(...args)),
      ),
      inspectStyleKit: Effect.fn("MotionService.inspectStyleKit")((kitId, version) =>
        fromWorkspace(() => Workspace.inspectMotionStyleKit(kitId, version, stateDir)),
      ),
      analyzeBeats: Effect.fn("MotionService.analyzeBeats")((...args) =>
        fromWorkspace(() => Workspace.analyzeMotionAudioBeats(...args)),
      ),
      renderStyleKitEpisode: Effect.fn("MotionService.renderStyleKitEpisode")(
        (root, threadId, input) =>
          fromWorkspace(() =>
            Workspace.renderMotionStyleKitEpisode(root, threadId, input, stateDir),
          ),
      ),
      renderStyleKitCover: Effect.fn("MotionService.renderStyleKitCover")(
        (root, threadId, input) =>
          fromWorkspace(() => Workspace.renderMotionStyleKitCover(root, threadId, input, stateDir)),
      ),
      verifyStyleQa: Effect.fn("MotionService.verifyStyleQa")((root, threadId, input) =>
        fromWorkspace(() => Workspace.verifyMotionStyleQa(root, threadId, input, stateDir)),
      ),
      exportNleBundle: Effect.fn("MotionService.exportNleBundle")((root, threadId, input) =>
        fromWorkspace(() => Workspace.exportMotionNleProject(root, threadId, input, stateDir)),
      ),
    });
  }),
);
