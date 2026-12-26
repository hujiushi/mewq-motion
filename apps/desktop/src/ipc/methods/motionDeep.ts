import { MotionDeepOptions, MotionDeepResult } from "@t3tools/contracts";
import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { buildMotionProject, projectOpenPath } from "../../motionProject.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";
import {
  MOTION_DEEP_CHANNEL,
  MOTION_DEEP_CANCEL,
  MOTION_DEEP_OPEN,
  MOTION_SURVEY_PROGRESS,
} from "../channels.ts";
import { motionPython } from "./motionSurvey.ts";

class ProjectOpenError extends Schema.TaggedError<ProjectOpenError>()("ProjectOpenError", {}) {}

export const makeMotionDeepMethods = Effect.gen(function* () {
  const env = yield* DesktopEnvironment;
  const python = yield* motionPython;
  const parent = env.path.join(env.homeDirectory, ".mewq-motion", "references");
  let active: { owner: number; controller: AbortController } | undefined;
  const projects = new Map<string, number>();
  yield* Effect.addFinalizer(() => Effect.sync(() => active?.controller.abort()));
  const analyze = makeIpcMethod({
    channel: MOTION_DEEP_CHANNEL,
    payload: Schema.Struct({ file: Schema.String, id: Schema.String, options: MotionDeepOptions }),
    result: MotionDeepResult,
    handler: ({ file, id, options }, event) =>
      Effect.promise(async (): Promise<typeof MotionDeepResult.Type> => {
        const owner = event?.sender.id;
        if (owner === undefined) return "failed";
        if (active) return "busy";
        const sender = Electron.webContents.fromId(owner);
        if (!sender || sender.isDestroyed()) return "failed";
        const controller = new AbortController();
        const abort = () => controller.abort();
        active = { owner, controller };
        sender.once("destroyed", abort);
        try {
          const result = await buildMotionProject(
            python,
            file,
            parent,
            options,
            (n) => {
              if (!sender.isDestroyed() && !controller.signal.aborted)
                sender.send(MOTION_SURVEY_PROGRESS, id, n);
            },
            controller.signal,
          );
          if (typeof result !== "string") projects.set(result.project, owner);
          return result;
        } finally {
          sender.removeListener("destroyed", abort);
          active = undefined;
        }
      }),
  });
  const cancel = makeIpcMethod({
    channel: MOTION_DEEP_CANCEL,
    payload: Schema.Void,
    result: Schema.Void,
    handler: (_, event) =>
      Effect.sync(() => {
        if (active && active.owner === event?.sender.id) active.controller.abort();
      }),
  });
  const open = makeIpcMethod({
    channel: MOTION_DEEP_OPEN,
    payload: Schema.Struct({ project: Schema.String, preview: Schema.Boolean }),
    result: Schema.Void,
    handler: ({ project, preview }, event) =>
      Effect.tryPromise({
        try: async () => {
          if (!event || projects.get(project) !== event.sender.id) throw new ProjectOpenError();
          const error = await Electron.shell.openPath(await projectOpenPath(project, preview));
          if (error) throw new ProjectOpenError();
        },
        catch: () => new ProjectOpenError(),
      }),
  });
  return { analyze, cancel, open };
});
