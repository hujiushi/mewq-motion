import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export function desktopExitAction(code, signal, expected) {
  if (expected) return "ignore";
  return code === 0 && signal === null ? "quit" : "restart";
}

export function createDesktopBackendReadyReader(entry, ready) {
  let lastBuild;
  return () => {
    try {
      const build = NodeFS.readFileSync(ready, "utf8").trim();
      if (!build || build === lastBuild || !NodeFS.statSync(entry).isFile()) return false;
      lastBuild = build;
      return true;
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EPERM" || error.code === "EBUSY") return false;
      throw error;
    }
  };
}

export function stopWindowsDevProcessTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const taskkill = NodePath.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "taskkill.exe",
    );
    NodeChildProcess.execFile(
      taskkill,
      ["/pid", String(child.pid), "/t", "/f"],
      { windowsHide: true, timeout: 5_000 },
      (error) => {
        if (error && child.exitCode === null && child.signalCode === null) {
          reject(error);
        } else {
          resolve();
        }
      },
    );
  });
}

export function startWindowsDesktopBackendBuild(serverDir, env) {
  const serverRoot = NodeFS.realpathSync(serverDir);
  const runtimeRoot = NodePath.join(serverRoot, ".electron-runtime");
  NodeFS.mkdirSync(runtimeRoot, { recursive: true });
  const resolvedRuntimeRoot = NodeFS.realpathSync(runtimeRoot);
  if (resolvedRuntimeRoot !== runtimeRoot) {
    throw new Error("The desktop development runtime must be inside the server package.");
  }
  const directory = NodeFS.mkdtempSync(NodePath.join(resolvedRuntimeRoot, "backend-"));
  const entry = NodePath.join(directory, "bin.mjs");
  const ready = NodePath.join(directory, "build-ready");
  const child = NodeChildProcess.spawn(
    process.execPath,
    [NodePath.join(serverDir, "node_modules", "vite-plus", "bin", "vp"), "pack", "--watch"],
    {
      cwd: serverRoot,
      env: {
        ...env,
        T3CODE_DESKTOP_DEV_BACKEND_DIR: directory,
      },
      windowsHide: true,
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  let error;
  child.once("error", (cause) => {
    error = cause;
  });
  const closed = new Promise((resolve) => {
    child.once("close", (code, signal) =>
      resolve(error ?? new Error(`Desktop backend pack watcher exited (${signal ?? code}).`)),
    );
  });
  return {
    entry,
    ready,
    directory,
    closed,
    readReadyBuild: createDesktopBackendReadyReader(entry, ready),
    async stop({ removeBundle = true } = {}) {
      await stopWindowsDevProcessTree(child);
      await closed;
      if (
        removeBundle &&
        NodePath.dirname(NodeFS.realpathSync(directory)) === resolvedRuntimeRoot
      ) {
        NodeFS.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    },
  };
}
