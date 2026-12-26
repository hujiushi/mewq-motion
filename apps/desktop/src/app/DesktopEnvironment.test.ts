import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopConfig from "./DesktopConfig.ts";

const defaultInput = {
  dirname: "/repo/apps/desktop/dist-electron",
  homeDirectory: "/Users/alice",
  platform: "darwin",
  processArch: "arm64",
  appVersion: "0.0.22",
  appPath: "/Applications/T3 Code.app/Contents/Resources/app.asar",
  isPackaged: false,
  resourcesPath: "/Applications/T3 Code.app/Contents/Resources",
  runningUnderArm64Translation: false,
} satisfies DesktopEnvironment.MakeDesktopEnvironmentInput;

const layerEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) =>
  DesktopEnvironment.layer({
    ...defaultInput,
    ...overrides,
  }).pipe(
    Layer.provide(
      Layer.mergeAll(NodeServices.layer, NodePath.layerPosix, DesktopConfig.layerTest(env)),
    ),
  );

const makeEnvironment = (
  overrides: Partial<DesktopEnvironment.MakeDesktopEnvironmentInput> = {},
  env: Record<string, string | undefined> = {},
) => DesktopEnvironment.DesktopEnvironment.pipe(Effect.provide(layerEnvironment(overrides, env)));

describe("DesktopEnvironment", () => {
  it.effect("uses the packaged Windows server sidecar as the backend root", () =>
    Effect.gen(function* () {
      const environment = yield* makeEnvironment({
        platform: "win32",
        isPackaged: true,
        appPath: "/install/resources/app.asar",
        resourcesPath: "/install/resources",
      });

      assert.equal(environment.appRoot, "/install/resources/app.asar");
      assert.equal(environment.serverRoot, "/install/resources/server.asar");
      assert.equal(
        environment.backendEntryPath,
        "/install/resources/server.asar/apps/server/dist/bin.mjs",
      );
      assert.equal(
        environment.clientAssetsDir,
        "/install/resources/server.asar/apps/server/dist/client",
      );
    }),
  );

  it.effect("isolates MewQ state from the installed T3 Code home", () =>
    Effect.gen(function* () {
      const development = yield* makeEnvironment(
        {},
        { VITE_DEV_SERVER_URL: "http://localhost:5173", T3CODE_HOME: "/Users/alice/.t3" },
      );
      const production = yield* makeEnvironment();

      assert.equal(development.stateDir, "/Users/alice/.mewq-motion/dev");
      assert.equal(production.stateDir, "/Users/alice/.mewq-motion/userdata");
      assert.equal(development.appUserModelId, "com.mewq.motion.dev");
      assert.equal(production.appUserModelId, "com.mewq.motion");
    }),
  );

  it.effect("uses an explicitly configured MewQ home for isolated smoke tests", () =>
    Effect.gen(function* () {
      const environment = yield* makeEnvironment(
        {},
        { MEWQ_MOTION_HOME: "/test/mewq", VITE_DEV_SERVER_URL: "http://localhost:5173" },
      );

      assert.equal(environment.baseDir, "/test/mewq");
      assert.equal(environment.stateDir, "/test/mewq/userdata");
    }),
  );

  it.effect("only launches a watched backend bundle in an unpackaged development app", () =>
    Effect.gen(function* () {
      const env = {
        VITE_DEV_SERVER_URL: "http://localhost:5173",
        T3CODE_DESKTOP_DEV_BACKEND_ENTRY: "/repo/apps/server/.electron-runtime/backend-dev/bin.mjs",
      };
      const development = yield* makeEnvironment({ platform: "win32" }, env);
      const packaged = yield* makeEnvironment({ platform: "win32", isPackaged: true }, env);

      assert.equal(development.backendEntryPath, env.T3CODE_DESKTOP_DEV_BACKEND_ENTRY);
      assert.equal(
        packaged.backendEntryPath,
        `${defaultInput.resourcesPath}/server.asar/apps/server/dist/bin.mjs`,
      );
    }),
  );
});
