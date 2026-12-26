import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "vite-plus/test";

import { createDesktopBackendReadyReader, desktopExitAction } from "./dev-backend.mjs";

it("stops watching after a normal close and still allows an explicit relaunch", () => {
  assert.equal(desktopExitAction(0, null, false), "quit");
  assert.equal(desktopExitAction(75, null, false), "restart");
  assert.equal(desktopExitAction(null, "SIGTERM", false), "restart");
  assert.equal(desktopExitAction(0, null, true), "ignore");
  assert.equal(desktopExitAction(1, null, true), "ignore");
});

it("restarts only for a new published build with an existing server entry", async ({
  onTestFinished,
}) => {
  const directory = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "mewq-watch-test-"));
  const entry = NodePath.join(directory, "bin.mjs");
  const ready = NodePath.join(directory, "ready");
  onTestFinished(async () => {
    await NodeFSP.rm(entry, { force: true });
    await NodeFSP.rm(ready, { force: true });
    await NodeFSP.rmdir(directory);
  });
  const read = createDesktopBackendReadyReader(entry, ready);

  assert.equal(read(), false);
  await NodeFSP.writeFile(entry, "console.log('partially written build');\n");
  assert.equal(read(), false);
  await NodeFSP.writeFile(ready, "build-1");
  assert.equal(read(), true);
  assert.equal(read(), false);

  await NodeFSP.writeFile(entry, "console.log('new entry');\n");
  assert.equal(read(), false);
  await NodeFSP.writeFile(ready, "build-2");
  assert.equal(read(), true);
  assert.equal(read(), false);
});
