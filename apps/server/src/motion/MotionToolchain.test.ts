// @effect-diagnostics nodeBuiltinImport:off -- Tool resolution must use real regular files on the host.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";

import { findMotionBrowser, findMotionFonts, findMotionTools } from "./MotionToolchain.ts";

it("discovers a packaged Windows media runtime without consulting the working directory", async () => {
  await using location = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-tools-"),
  );
  const root = NodePath.join(location.path, "resources", "mewq-motion-runtime");
  const paths = {
    ffmpeg: NodePath.join(root, "ffmpeg", "bin", "ffmpeg.exe"),
    ffprobe: NodePath.join(root, "ffmpeg", "bin", "ffprobe.exe"),
    hyperframes: NodePath.join(
      root,
      "hyperframes",
      "node_modules",
      "hyperframes",
      "bin",
      "hyperframes.mjs",
    ),
    chromium: NodePath.join(root, "chromium", "chrome.exe"),
    coverFont: NodePath.join(root, "font", "cover.ttf"),
  };
  for (const path of Object.values(paths)) {
    await NodeFSP.mkdir(NodePath.dirname(path), { recursive: true });
    await NodeFSP.writeFile(path, "placeholder");
  }
  const executable = NodePath.join(location.path, "MewQ Motion.exe");
  expect(findMotionTools({}, "win32", executable)).toEqual(paths);
  expect(findMotionTools({}, "linux", executable)).toEqual({});
  expect(
    findMotionTools({ MEWQ_MOTION_RUNTIME_DIR: "./resources" }, "win32", "elsewhere.exe"),
  ).toEqual({});
  await NodeFSP.unlink(paths.ffprobe);
  expect(findMotionTools({}, "win32", executable)).not.toHaveProperty("ffprobe");
});

it("uses installed Chrome on Windows when the configured and cached browsers are missing", async () => {
  await using location = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-browser-"),
  );
  const programs = NodePath.join(location.path, "Program Files");
  const chrome = NodePath.join(programs, "Google", "Chrome", "Application", "chrome.exe");
  const bundled = NodePath.join(location.path, "chrome.exe");
  const configured = NodePath.join(location.path, "preferred.exe");
  const environment = { ProgramFiles: programs, HYPERFRAMES_BROWSER_PATH: configured };
  await NodeFSP.mkdir(NodePath.dirname(chrome), { recursive: true });
  await NodeFSP.writeFile(chrome, "");
  expect(findMotionBrowser(environment, "win32", bundled)).toBe(chrome);
  expect(findMotionBrowser(environment, "linux", bundled)).toBeUndefined();
  await NodeFSP.writeFile(bundled, "");
  expect(findMotionBrowser(environment, "win32", bundled)).toBe(bundled);
  await NodeFSP.writeFile(configured, "");
  expect(findMotionBrowser(environment, "win32", bundled)).toBe(configured);
});

it("prefers packaged runtime fonts and falls back to Windows system CJK fonts", async () => {
  await using location = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-fonts-"),
  );
  const runtimeDir = NodePath.join(location.path, "resources", "mewq-motion-runtime");
  const fontsDir = NodePath.join(runtimeDir, "fonts");
  const displayFont = NodePath.join(fontsDir, "NotoSerifSC-Display.woff2");
  const bodyFont = NodePath.join(fontsDir, "NotoSansSC-Body.ttf");
  const monoFont = NodePath.join(fontsDir, "JetBrainsMono.woff2");
  await NodeFSP.mkdir(fontsDir, { recursive: true });
  await Promise.all([
    NodeFSP.writeFile(displayFont, "display"),
    NodeFSP.writeFile(bodyFont, "body"),
    NodeFSP.writeFile(monoFont, "mono"),
  ]);
  const executable = NodePath.join(location.path, "MewQ Motion.exe");
  expect(findMotionFonts({ WINDIR: location.path }, "win32", executable)).toEqual({
    display: displayFont,
    body: bodyFont,
    mono: monoFont,
  });

  // Falls back to coverFont + Windows Fonts when runtime/fonts is absent
  await NodeFSP.rm(fontsDir, { recursive: true, force: true });
  const coverFont = NodePath.join(runtimeDir, "font", "cover.ttf");
  const fakeWinDir = NodePath.join(location.path, "FakeWindows");
  const fakeWinFonts = NodePath.join(fakeWinDir, "Fonts");
  await NodeFSP.mkdir(NodePath.dirname(coverFont), { recursive: true });
  await NodeFSP.mkdir(fakeWinFonts, { recursive: true });
  const msyh = NodePath.join(fakeWinFonts, "msyh.ttc");
  const msyhbd = NodePath.join(fakeWinFonts, "msyhbd.ttc");
  await Promise.all([
    NodeFSP.writeFile(coverFont, "cover"),
    NodeFSP.writeFile(msyh, "msyh"),
    NodeFSP.writeFile(msyhbd, "msyhbd"),
  ]);
  expect(findMotionFonts({ WINDIR: fakeWinDir }, "win32", executable)).toEqual({
    display: coverFont,
    body: msyh,
  });

  // Without packaged fonts, falls back cleanly to system Windows fonts
  await NodeFSP.unlink(coverFont);
  expect(findMotionFonts({ WINDIR: fakeWinDir }, "win32", executable)).toEqual({
    display: msyhbd,
    body: msyh,
  });
});
