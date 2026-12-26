// @effect-diagnostics nodeBuiltinImport:off -- Tests use an isolated SQLite catalog.
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { ThreadId } from "@t3tools/contracts";
import { it, expect } from "@effect/vitest";
import {
  motionLibraryPage,
  uncheckedMotionThreads,
  updateMotionVideoIndex,
} from "./MotionVideoIndex.ts";
import { createMotionProject } from "./MotionWorkspace.ts";

it("finds a generated video beyond 24 empty boards and pages ties within authorized threads", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "motion-page-"));
  try {
    const ids = Array.from({ length: 30 }, (_, i) => ThreadId.make(String(i).padStart(2, "0")));
    const threads = new Map(ids.map((id) => [id, id]));
    expect(uncheckedMotionThreads(dir, ids)).toContain(ids[24]);
    await createMotionProject(dir, undefined, ids[24], undefined, dir);
    expect(motionLibraryPage(dir, threads).items.map((item) => item.threadId)).toEqual([ids[24]]);
    for (const id of ids)
      updateMotionVideoIndex(
        dir,
        id,
        ["b", "a"].map((videoRevisionId) => ({
          videoId: "film",
          videoRevisionId,
          title: id,
          status: "draft",
          updatedAt: "2026-01-01T00:00:00Z",
        })),
      );
    threads.delete(ids[0]!);
    const first = motionLibraryPage(dir, threads);
    expect(first.items).toHaveLength(24);
    expect(first.items[0]).toMatchObject({
      versionCount: 2,
      video: { versions: [{ videoRevisionId: "a" }] },
    });
    const second = motionLibraryPage(dir, threads, first.next);
    expect([...first.items, ...second.items].map((item) => item.threadId)).toEqual(ids.slice(1));
    expect(second.next).toBeUndefined();
    expect(uncheckedMotionThreads(dir, ids)).toEqual([]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
