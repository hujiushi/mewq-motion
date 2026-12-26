import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import {
  desktopDir,
  resolveDevProtocolClient,
  resolveElectronLaunchCommand,
} from "./electron-launcher.mjs";
import {
  desktopExitAction,
  startWindowsDesktopBackendBuild,
  stopWindowsDevProcessTree,
} from "./dev-backend.mjs";
import { waitForResources } from "./wait-for-resources.mjs";

const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim();
if (!devServerUrl) {
  throw new Error("VITE_DEV_SERVER_URL is required for desktop development.");
}

const devServer = new URL(devServerUrl);
const port = Number.parseInt(devServer.port, 10);
if (!Number.isInteger(port) || port <= 0) {
  throw new Error(`VITE_DEV_SERVER_URL must include an explicit port: ${devServerUrl}`);
}

const requiredFiles = [
  "dist-electron/main.cjs",
  "dist-electron/electron/WindowsForegroundFocusWorker.cjs",
  "dist-electron/preload.cjs",
  "dist-electron/snapShot/GlobalShiftShortcutWorker.cjs",
  "dist-electron/snapShot/RegionSnapShotWorker.cjs",
  "dist-electron/snapShot/SnapShotAccessibilityWorker.cjs",
];
const watchedDirectories = [
  { directory: "dist-electron", files: new Set(["main.cjs", "preload.cjs"]) },
  {
    directory: "dist-electron/electron",
    files: new Set(["WindowsForegroundFocusWorker.cjs"]),
  },
  {
    directory: "dist-electron/snapShot",
    files: new Set([
      "GlobalShiftShortcutWorker.cjs",
      "RegionSnapShotWorker.cjs",
      "SnapShotAccessibilityWorker.cjs",
    ]),
  },
];
const forcedShutdownTimeoutMs = 1_500;
const restartDebounceMs = 120;
const childTreeGracePeriodMs = 1_200;
const remoteDebuggingPort = process.env.T3CODE_DESKTOP_REMOTE_DEBUGGING_PORT?.trim();
const desktopQuitFile = process.env.MEWQ_DESKTOP_QUIT_FILE?.trim();
// oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone dev script has no Effect runtime.
const hostPlatform = NodeOS.platform();
const parentPid = process.ppid;
const parentWatchIntervalMs = 1_000;

const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;

let shuttingDown = false;
let restartTimer = null;
let currentApp = null;
let restartQueue = Promise.resolve();
let desktopBackend;
let devProtocolClient;
const expectedExits = new WeakSet();
const watchers = [];

function killChildTreeByPid(pid, signal) {
  if (hostPlatform === "win32" || typeof pid !== "number") {
    return;
  }

  NodeChildProcess.spawnSync("pkill", [`-${signal}`, "-P", String(pid)], { stdio: "ignore" });
}

function cleanupStaleDevApps() {
  if (hostPlatform === "win32") {
    return;
  }

  const escapedDesktopDir = desktopDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  NodeChildProcess.spawnSync(
    "pkill",
    ["-f", "--", `(^| )--t3code-dev-root=${escapedDesktopDir}( |$)`],
    {
      stdio: "ignore",
    },
  );
}

function startApp() {
  if (shuttingDown || currentApp !== null) {
    return;
  }

  const electronArgs = remoteDebuggingPort
    ? [`--remote-debugging-port=${remoteDebuggingPort}`]
    : [];
  const launchArgs = devProtocolClient
    ? electronArgs
    : [...electronArgs, `--t3code-dev-root=${desktopDir}`, "dist-electron/main.cjs"];
  const electronCommand = resolveElectronLaunchCommand(launchArgs);
  const app = NodeChildProcess.spawn(electronCommand.electronPath, electronCommand.args, {
    cwd: desktopDir,
    env: childEnv,
    stdio: "inherit",
  });

  currentApp = app;

  app.once("error", () => {
    if (currentApp === app) {
      currentApp = null;
    }

    if (!shuttingDown) {
      scheduleRestart();
    }
  });

  app.once("exit", (code, signal) => {
    if (currentApp === app) {
      currentApp = null;
    }

    const action = desktopExitAction(code, signal, shuttingDown || expectedExits.has(app));
    if (action === "restart") scheduleRestart();
    if (action === "quit" && hostPlatform === "win32") void shutdown(0);
  });
}

async function stopApp() {
  const app = currentApp;
  if (!app) {
    return;
  }

  expectedExits.add(app);
  if (hostPlatform === "win32") {
    await stopWindowsDevProcessTree(app);
    if (currentApp === app) currentApp = null;
    return;
  }
  currentApp = null;

  await new Promise((resolve) => {
    let settled = false;

    const finish = () => {
      if (settled) {
        return;
      }

      settled = true;
      resolve();
    };

    app.once("exit", finish);
    app.kill("SIGTERM");
    killChildTreeByPid(app.pid, "TERM");
    cleanupStaleDevApps();

    setTimeout(() => {
      if (settled) return;
      app.kill("SIGKILL");
      killChildTreeByPid(app.pid, "KILL");
      cleanupStaleDevApps();
      finish();
    }, forcedShutdownTimeoutMs).unref();
  });
}

function scheduleRestart() {
  if (shuttingDown) {
    return;
  }

  if (restartTimer) {
    clearTimeout(restartTimer);
  }

  restartTimer = setTimeout(() => {
    restartTimer = null;
    restartQueue = restartQueue
      .catch(() => undefined)
      .then(async () => {
        if (shuttingDown) return;
        await stopApp();
        if (!shuttingDown) {
          startApp();
        }
      })
      .catch((error) => {
        console.error(
          `[desktop-dev] Could not restart this Electron process tree: ${error.message}`,
        );
      });
  }, restartDebounceMs);
}

function startWatchers() {
  const sources =
    desktopBackend === undefined
      ? [...watchedDirectories, { directory: "../server/dist", files: new Set(["bin.mjs"]) }]
      : watchedDirectories;
  for (const { directory, files } of sources) {
    const watcher = NodeFS.watch(
      NodePath.join(desktopDir, directory),
      { persistent: true },
      (_eventType, filename) => {
        if (typeof filename !== "string" || !files.has(filename)) {
          return;
        }

        scheduleRestart();
      },
    );

    watchers.push(watcher);
  }
  if (desktopBackend) {
    const backend = desktopBackend;
    const checkReady = () => {
      if (!backend.readReadyBuild()) return;
      console.log("[desktop-dev] Server bundle rebuilt. Restarting MewQ Motion.");
      scheduleRestart();
    };
    watchers.push(
      NodeFS.watch(backend.directory, { persistent: true }, (_event, filename) => {
        if (filename === null || filename === NodePath.basename(backend.ready)) checkReady();
      }),
    );
    checkReady();
  }
}

function killChildTree(signal) {
  if (hostPlatform === "win32") {
    return;
  }

  NodeChildProcess.spawnSync("pkill", [`-${signal}`, "-P", String(process.pid)], {
    stdio: "ignore",
  });
}

async function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;

  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }

  for (const watcher of watchers) {
    watcher.close();
  }

  await restartQueue;
  const appStopped = await stopApp().then(
    () => true,
    (error) => {
      console.error(`[desktop-dev] Could not stop this Electron process tree: ${error.message}`);
      return false;
    },
  );
  if (desktopBackend) {
    await desktopBackend.stop({ removeBundle: appStopped }).catch((error) => {
      console.error(
        `[desktop-dev] Could not remove this session's backend bundle: ${error.message}`,
      );
    });
  }
  killChildTree("TERM");
  await new Promise((resolve) => {
    setTimeout(resolve, childTreeGracePeriodMs);
  });
  killChildTree("KILL");

  if (exitCode === 0 && desktopQuitFile) {
    try {
      NodeFS.writeFileSync(desktopQuitFile, "closed\n", { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST")
        console.error(`[desktop-dev] Could not report quit: ${error.message}`);
    }
  }
  process.exit(exitCode);
}

process.once("SIGINT", () => {
  void shutdown(130);
});
process.once("SIGTERM", () => {
  void shutdown(143);
});
process.once("SIGHUP", () => {
  void shutdown(129);
});

try {
  NodeChildProcess.execFileSync(
    process.execPath,
    [NodePath.join(desktopDir, "scripts/build-browser-secret.mjs")],
    { stdio: "inherit" },
  );
  NodeChildProcess.execFileSync(
    process.execPath,
    [NodePath.join(desktopDir, "scripts/build-apple-speech.mjs")],
    { stdio: "inherit" },
  );

  let backendFiles = ["../server/dist/bin.mjs"];
  if (hostPlatform === "win32") {
    desktopBackend = startWindowsDesktopBackendBuild(
      NodePath.resolve(desktopDir, "../server"),
      childEnv,
    );
    childEnv.T3CODE_DESKTOP_DEV_BACKEND_ENTRY = desktopBackend.entry;
    backendFiles = [desktopBackend.entry, desktopBackend.ready];
  }
  const resourcesReady = waitForResources({
    baseDir: desktopDir,
    files: [...requiredFiles, ...backendFiles],
    tcpHost: devServer.hostname,
    tcpPort: port,
  });
  if (desktopBackend) {
    await Promise.race([
      resourcesReady,
      desktopBackend.closed.then((error) => {
        throw error;
      }),
    ]);
    desktopBackend.readReadyBuild();
    void desktopBackend.closed.then((error) => {
      if (!shuttingDown)
        console.error(`[desktop-dev] ${error.message} The last successful build stays available.`);
    });
  } else {
    await resourcesReady;
  }

  if (!shuttingDown) {
    devProtocolClient = resolveDevProtocolClient();
    if (devProtocolClient) {
      childEnv.T3CODE_DESKTOP_APP_USER_MODEL_ID = devProtocolClient.appBundleId;
      childEnv.T3CODE_DESKTOP_PROTOCOL_REGISTRATION_MANAGED = "1";
    }
    startWatchers();
    cleanupStaleDevApps();
    startApp();
  }
} catch (error) {
  console.error(error);
  await shutdown(1);
}

// A parent killed without forwarding a signal leaves us reparented (to a subreaper on Linux, not
// necessarily PID 1), and nothing else would ever stop the restart loop. This only notices the
// death of our direct parent, so vite.config.ts launches us without a shell in between. Windows
// never reparents, and reading process.ppid there snapshots the process table.
if (hostPlatform !== "win32") {
  setInterval(() => {
    if (process.ppid !== parentPid) {
      void shutdown(129);
    }
  }, parentWatchIntervalMs).unref();
}
