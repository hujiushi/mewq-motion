import * as Electron from "electron";
import { MotionSurveyResult } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { DesktopEnvironment } from "../../app/DesktopEnvironment.ts";
import { runSurvey } from "../../motionSurvey.ts";
import { MOTION_SURVEY_CHANNEL, MOTION_SURVEY_PROGRESS } from "../channels.ts";
import { makeIpcMethod } from "../DesktopIpc.ts";

export const motionPython = Effect.gen(function* () {
  const env = yield* DesktopEnvironment;
  const runtime = env.isPackaged
    ? env.path.join(env.homeDirectory, ".mewq-motion", "tools", "rea-video")
    : env.path.join(env.rootDir, ".git", "mewq-toolchain", "rea-video");
  return env.path.join(runtime, env.platform === "win32" ? "Scripts/python.exe" : "bin/python");
});
export const makeMotionSurveyMethod = Effect.gen(function* () {
  const python = yield* motionPython;
  return makeIpcMethod({
    channel: MOTION_SURVEY_CHANNEL,
    payload: Schema.Struct({ file: Schema.String, id: Schema.String }),
    result: MotionSurveyResult,
    handler: ({ file, id }, event) =>
      Effect.promise(() =>
        runSurvey(python, file, (percent) => {
          const sender = event && Electron.webContents.fromId(event.sender.id);
          if (sender && !sender.isDestroyed()) sender.send(MOTION_SURVEY_PROGRESS, id, percent);
        }),
      ),
  });
});
