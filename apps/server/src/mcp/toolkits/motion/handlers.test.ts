import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  DARK_ENGRAVING_KIT_ID,
  EnvironmentId,
  MessageId,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type MotionEpisodeSpec,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import { mewqMotionWorkflowRecord } from "@t3tools/shared/composerContextReferences";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../../../config.ts";
import { getBuiltinStyleKit } from "../../../motion/MotionStyleKits.ts";
import * as MotionService from "../../../motion/MotionService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as Project from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as MotionHandlers from "./handlers.ts";
import { MotionToolkit, MotionAnalysisToolkit } from "./tools.ts";

it.effect(
  "resumes the originally selected video version and refuses a caller without a thread",
  () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("motion-thread");
      const workspace = "D:/test/motion-worktree";
      const shell = { ...liveThreadShell(threadId), worktreePath: workspace };
      const activeRunId = shell.activeRunId!;
      const firstRunId = RunId.make("run:original");
      const intermediateRunId = RunId.make("run:first-restart");
      const unrelatedRunId = RunId.make("run:unrelated");
      const target = { videoId: "work", videoRevisionId: "revision" };
      const unrelatedTarget = { videoId: "other", videoRevisionId: "revision" };
      const scopedId = ThreadId.make("scoped-motion-id");
      const calls: Array<{ root: string; threadId: string | undefined }> = [];
      const runs = [firstRunId, unrelatedRunId, intermediateRunId, activeRunId].map(
        (id, index): OrchestrationV2Run => ({
          id,
          threadId,
          ordinal: index + 1,
          providerInstanceId: shell.providerInstanceId,
          modelSelection: shell.modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make(`message:${id}`),
          rootNodeId: null,
          activeAttemptId: null,
          status: id === activeRunId ? "running" : "cancelled",
          requestedAt: shell.createdAt,
          startedAt: shell.createdAt,
          completedAt: null,
          checkpointId: null,
          contextHandoffId: null,
          ...(id === activeRunId && { restartContinuationOfRunId: intermediateRunId }),
          ...(id === intermediateRunId && { restartContinuationOfRunId: firstRunId }),
        }),
      );
      const messages = runs.map((run) => ({
        id: run.userMessageId,
        runId: run.id,
        threadId,
        nodeId: null,
        createdBy: "user" as const,
        creationSource: "web" as const,
        role: "user" as const,
        text: "Render the selected video.",
        attachments: [],
        streaming: false,
        createdAt: shell.createdAt,
        updatedAt: shell.updatedAt,
        ...(run.id === firstRunId || run.id === unrelatedRunId
          ? {
              context: {
                version: 1 as const,
                records: [
                  mewqMotionWorkflowRecord({}, run.id === firstRunId ? target : unrelatedTarget),
                ],
              },
            }
          : {}),
      }));
      const scope: McpInvocationContext.McpInvocationScope = {
        environmentId: EnvironmentId.make("motion-environment"),
        requestNamespace: "motion-provider-session",
        thread: {
          threadId,
          providerSessionId: "motion-provider-session",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
        capabilities: new Set(["orchestration"]),
        issuedAt: 0,
      };
      const dependencies = Layer.mergeAll(
        Layer.mock(Project.ProjectService)({}),
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: () => Effect.succeed(shell),
          getProjectThreadRecords: (_input, _fields, filter) =>
            Effect.succeed<OrchestrationV2ThreadProjection>({
              ...idleThreadProjection(shell),
              runs: runs.filter((run) => !filter?.runIds || filter.runIds.includes(run.id)),
              messages: messages.filter(
                (message) => !filter?.messageRunIds || filter.messageRunIds.includes(message.runId),
              ),
            }),
        }),
        Layer.mock(MotionService.MotionService)({
          resolveTarget: (root, owner, selected) =>
            Effect.sync(() => {
              expect(root).toBe(workspace);
              expect(owner).toBe(threadId);
              expect(selected).toEqual(target);
              return scopedId;
            }),
          inspectEdit: (root, threadId, expectedTimelineId) =>
            Effect.sync(() => {
              expect({ root, threadId, expectedTimelineId }).toEqual({
                root: workspace,
                threadId: scopedId,
                expectedTimelineId: "cut",
              });
              return {
                baseToken: "token",
                fps: 30,
                timeline: { version: 1 as const, id: "cut", sourceVolume: 1, audio: [], video: [] },
              };
            }),
          analyzeEdit: (root, threadId, input) =>
            Effect.sync(() => {
              expect({ root, threadId, input }).toEqual({
                root: workspace,
                threadId: scopedId,
                input: { baseToken: "token", mode: "quality" },
              });
              return {
                report: {
                  mode: input.mode,
                  baseToken: input.baseToken,
                  fps: 30,
                  totalFrames: 60,
                  source: "preview",
                  quality: { status: "checked" as const, issues: [], audio: false },
                },
              };
            }),
          proposeEdit: (root, threadId, input) =>
            Effect.sync(() => {
              expect({ root, threadId }).toEqual({ root: workspace, threadId: scopedId });
              expect(input.operations).toEqual([
                { type: "grade", clipId: "clip", grade: { brightness: 0.1 } },
              ]);
              return { proposalId: "candidate", summary: input.summary };
            }),
          render: (root, sceneId, threadId) =>
            Effect.sync(() => {
              calls.push({ root, threadId });
              return { sceneId, relativePath: ".mewq-motion/scenes/intro.mp4", cached: false };
            }),
        }),
      );
      const toolkit = yield* MotionToolkit.pipe(
        Effect.provide(
          McpToolAccess.HandlersLayer.layer(MotionHandlers.layer).pipe(Layer.provide(dependencies)),
        ),
      );
      const invoke = (thread: typeof scope.thread) =>
        toolkit
          .handle("mewq_motion_render", { sceneId: "intro" })
          .pipe(
            Stream.unwrap,
            Stream.runCollect,
            Effect.provideService(McpInvocationContext.McpInvocationContext, { ...scope, thread }),
            Effect.provide(dependencies),
          );
      const rendered = yield* invoke(scope.thread);
      expect(rendered.at(-1)?.result).toMatchObject({
        sceneId: "intro",
        relativePath: ".mewq-motion/scenes/intro.mp4",
      });
      const inspected = yield* toolkit
        .handle("mewq_motion_inspect_edit", { expectedTimelineId: "cut" })
        .pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
          Effect.provide(dependencies),
        );
      expect(inspected.at(-1)?.result).toMatchObject({ baseToken: "token" });
      const analysis = yield* MotionAnalysisToolkit.pipe(
        Effect.provide(
          McpToolAccess.HandlersLayer.layer(MotionHandlers.analysisLayer).pipe(
            Layer.provide(dependencies),
          ),
        ),
      );
      const analyzed = yield* analysis
        .handle("mewq_motion_analyze_edit", { baseToken: "token", mode: "quality" })
        .pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
          Effect.provide(dependencies),
        );
      expect(analyzed.at(-1)?.result).toMatchObject({ report: { quality: { status: "checked" } } });
      const staged = yield* toolkit
        .handle("mewq_motion_propose_edit", {
          baseToken: "token",
          summary: "Lighten",
          operations: [{ type: "grade", clipId: "clip", grade: { brightness: 0.1 } }],
        })
        .pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
          Effect.provide(dependencies),
        );
      expect(staged.at(-1)?.result).toMatchObject({ proposalId: "candidate" });
      const refused = yield* invoke(undefined);
      expect(refused.at(-1)?.result).toMatchObject({ _tag: "OrchestratorMcpFailure" });
      expect(calls).toEqual([{ root: workspace, threadId: scopedId }]);
    }),
);

it.effect("routes Style Kit inspect, beat analysis, episode render, and QA verify tools", () =>
  Effect.gen(function* () {
    const threadId = ThreadId.make("kit-thread");
    const workspace = "D:/test/kit-worktree";
    const shell = { ...liveThreadShell(threadId), worktreePath: workspace };
    const activeRunId = shell.activeRunId!;
    const activeRun: OrchestrationV2Run = {
      id: activeRunId,
      threadId,
      ordinal: 1,
      providerInstanceId: shell.providerInstanceId,
      modelSelection: shell.modelSelection,
      providerThreadId: null,
      userMessageId: MessageId.make(`message:${activeRunId}`),
      rootNodeId: null,
      activeAttemptId: null,
      status: "running",
      requestedAt: shell.createdAt,
      startedAt: shell.createdAt,
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    };
    const kit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;
    const episode: MotionEpisodeSpec = {
      kitId: DARK_ENGRAVING_KIT_ID,
      kitVersion: 2,
      title: "霍去病·封狼居胥",
      subject: "霍去病",
      ratio: "16:9",
      scenes: [
        {
          id: "opening",
          archetype: "hero-monolith",
          title: "冠军侯出塞",
          subtitle: "元狩四年，二十二岁率五万骑北击匈奴。",
          startSeconds: 0,
          endSeconds: 3,
        },
      ],
    };
    const scope: McpInvocationContext.McpInvocationScope = {
      environmentId: EnvironmentId.make("kit-env"),
      requestNamespace: "kit-session",
      thread: {
        threadId,
        providerSessionId: "kit-session",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: undefined,
      capabilities: new Set(["orchestration"]),
      issuedAt: 0,
    };
    const qaReport = {
      passed: true,
      kitId: kit.id,
      kitVersion: kit.version,
      gates: {
        schema: "pass" as const,
        layout: "pass" as const,
        fingerprint: "pass" as const,
        technical: "pass" as const,
      },
      issues: [],
    };
    const dependencies = Layer.mergeAll(
      Layer.mock(Project.ProjectService)({}),
      ServerConfig.layerTest(workspace, { prefix: "mewq-mcp-kit-" }).pipe(
        Layer.provide(NodeServices.layer),
      ),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadShell: () => Effect.succeed(shell),
        getProjectThreadRecords: () =>
          Effect.succeed<OrchestrationV2ThreadProjection>({
            ...idleThreadProjection(shell),
            runs: [activeRun],
          }),
      }),
      Layer.mock(MotionService.MotionService)({
        inspectStyleKit: (kitId, version) =>
          Effect.sync(() => {
            expect({ kitId, version }).toEqual({ kitId: DARK_ENGRAVING_KIT_ID, version: 2 });
            return {
              kit,
              tier: "free" as const,
              source: "builtin" as const,
              entitled: true,
              entitlement: { tier: "free" as const, licensedKitIds: [], source: "default" as const },
              availableKits: [
                {
                  id: kit.id,
                  version: kit.version,
                  name: kit.name,
                  freedom: kit.freedom,
                  visualTheme: kit.visualTheme ?? ("dark-engraving" as const),
                  tier: "free" as const,
                  source: "builtin" as const,
                  entitled: true,
                  ratios: [...kit.ratios],
                },
              ],
              lockedFonts: { display: true, body: true, mono: false },
            };
          }),
        analyzeBeats: (root, owner, audioInput) =>
          Effect.sync(() => {
            expect(root).toBe(workspace);
            expect(owner).toBe(threadId);
            expect(audioInput).toEqual({
              path: "music/theme.wav",
              fileName: "theme.wav",
              projectRelative: true,
            });
            return {
              audioHash: "a".repeat(64),
              fileName: "theme.wav",
              durationSeconds: 3,
              fps: 30,
              hits: [0.5, 1.5, 2.5],
              soft: [1.0, 2.0],
              strongBeats: 3,
              softBeats: 2,
              suggestedBpm: 120,
            };
          }),
        renderStyleKitEpisode: (root, owner, input) =>
          Effect.sync(() => {
            expect(root).toBe(workspace);
            expect(owner).toBe(threadId);
            expect(input.episode).toEqual(episode);
            expect(input.expectedAudioHash).toBe("a".repeat(64));
            return {
              passed: true,
              takeId: "11111111-1111-4111-8111-111111111111",
              directory: ".mewq-motion/engraving/session/11111111-1111-4111-8111-111111111111",
              videoPath:
                ".mewq-motion/engraving/session/11111111-1111-4111-8111-111111111111/engraving-22222222-2222-4222-8222-222222222222.mp4",
              previewFramePath:
                ".mewq-motion/engraving/session/11111111-1111-4111-8111-111111111111/engraving-22222222-2222-4222-8222-222222222222.jpg",
              storyboard: {
                title: episode.title,
                scenes: [
                  {
                    id: "opening",
                    title: "冠军侯出塞",
                    caption: "元狩四年，二十二岁率五万骑北击匈奴。",
                    startSeconds: 0,
                    endSeconds: 3,
                  },
                ],
              },
              qaReport,
            };
          }),
        verifyStyleQa: (root, owner, input) =>
          Effect.sync(() => {
            expect(root).toBe(workspace);
            expect(owner).toBe(threadId);
            expect(input.takeId).toBe("11111111-1111-4111-8111-111111111111");
            return qaReport;
          }),
        renderStyleKitCover: (root, owner, input) =>
          Effect.sync(() => {
            expect(root).toBe(workspace);
            expect(owner).toBe(threadId);
            expect(input.ratio).toBe("3:4");
            return {
              kitId: kit.id,
              kitVersion: kit.version,
              ratio: "3:4" as const,
              width: 900,
              height: 1200,
              pngPath: ".mewq-motion/cover-3x4.png",
              htmlPath: ".mewq-motion/cover-3x4.html",
            };
          }),
        exportNleBundle: (root, owner, input) =>
          Effect.sync(() => {
            expect(root).toBe(workspace);
            expect(owner).toBe(threadId);
            expect(input.format).toBe("all");
            return {
              format: "all" as const,
              directory: `${workspace}/exports/bundle`,
              relativeDirectory: "exports/bundle",
              files: ["video.mp4", "subtitles.srt", "premiere.xml", "jianying-draft/draft_content.json"],
            };
          }),
      }),
    );

    const toolkit = yield* MotionToolkit.pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(MotionHandlers.layer).pipe(Layer.provide(dependencies)),
      ),
    );
    const callTool = <
      K extends
        | "mewq_motion_inspect_style_kit"
        | "mewq_motion_analyze_beats"
        | "mewq_motion_render_episode"
        | "mewq_motion_qa_verify"
        | "mewq_motion_render_cover"
        | "mewq_motion_export_bundle",
    >(
      name: K,
      params: Parameters<typeof toolkit.handle<K>>[1],
    ) =>
      toolkit
        .handle(name, params)
        .pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
          Effect.provide(dependencies),
        );

    const inspected = yield* callTool("mewq_motion_inspect_style_kit", {
      kitId: DARK_ENGRAVING_KIT_ID,
      version: 2,
    });
    expect(inspected.at(-1)?.result).toMatchObject({
      kit: { id: DARK_ENGRAVING_KIT_ID, version: 2 },
      lockedFonts: { display: true, body: true },
    });

    const analyzed = yield* callTool("mewq_motion_analyze_beats", {
      audioPath: "music/theme.wav",
    });
    expect(analyzed.at(-1)?.result).toMatchObject({
      strongBeats: 3,
      suggestedBpm: 120,
    });

    const rendered = yield* callTool("mewq_motion_render_episode", {
      episode,
      audioPath: "music/theme.wav",
      expectedAudioHash: "a".repeat(64),
    });
    expect(rendered.at(-1)?.result).toMatchObject({
      passed: true,
      qaReport: { passed: true },
    });

    const verified = yield* callTool("mewq_motion_qa_verify", {
      takeId: "11111111-1111-4111-8111-111111111111",
    });
    expect(verified.at(-1)?.result).toMatchObject({
      passed: true,
      gates: { schema: "pass", layout: "pass", fingerprint: "pass", technical: "pass" },
    });

    const cover = yield* callTool("mewq_motion_render_cover", {
      kitId: DARK_ENGRAVING_KIT_ID,
      title: "霍去病·封狼居胥",
      ratio: "3:4",
    });
    expect(cover.at(-1)?.result).toMatchObject({ width: 900, height: 1200, ratio: "3:4" });

    const bundle = yield* callTool("mewq_motion_export_bundle", { format: "all" });
    expect(bundle.at(-1)?.result).toMatchObject({
      format: "all",
      files: expect.arrayContaining(["premiere.xml", "jianying-draft/draft_content.json"]),
    });
  }),
);
