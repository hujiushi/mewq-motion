// @effect-diagnostics nodeBuiltinImport:off -- Rebuildable local index for Motion workspace summaries.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { ThreadId, MotionVideoVersionSummary } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

const decode = Schema.decodeUnknownSync(MotionVideoVersionSummary);

function openCatalog(stateDir: string) {
  NodeFS.mkdirSync(stateDir, { recursive: true });
  const database = new NodeSqlite.DatabaseSync(NodePath.join(stateDir, "motion-catalog.sqlite"));
  database.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS motion_videos (
      thread_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      revision_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      PRIMARY KEY (thread_id, video_id, revision_id)
    );
    CREATE TABLE IF NOT EXISTS motion_checked(thread_id TEXT PRIMARY KEY, attempted INTEGER);
    CREATE INDEX IF NOT EXISTS motion_recent ON motion_videos(
      json_extract(summary,'$.updatedAt') DESC, thread_id, video_id, revision_id);
  `);
  return database;
}

export function indexMotionVersion(
  stateDir: string,
  threadId: string,
  item: MotionVideoVersionSummary,
) {
  using db = openCatalog(stateDir);
  db.prepare("INSERT OR REPLACE INTO motion_videos VALUES (?,?,?,?)").run(
    threadId,
    item.videoId,
    item.videoRevisionId,
    JSON.stringify(item),
  );
}

export function uncheckedMotionThreads(stateDir: string, ids: readonly ThreadId[]) {
  using db = openCatalog(stateDir);
  const batch = db
    .prepare(`
    SELECT j.value FROM json_each(?) j LEFT JOIN motion_checked c ON c.thread_id=j.value
    WHERE c.thread_id IS NULL OR c.attempted IS NOT NULL
    ORDER BY c.attempted LIMIT 33
  `)
    .all(JSON.stringify(ids))
    .map((row) => ThreadId.make(String(row.value)));
  if (batch.length)
    db.prepare(`
    INSERT INTO motion_checked SELECT value,unixepoch('subsec')*1000 FROM json_each(?) WHERE true
    ON CONFLICT(thread_id) DO UPDATE SET attempted=excluded.attempted
  `).run(JSON.stringify(batch.slice(0, 32)));
  return batch;
}

export function motionLibraryPage(
  stateDir: string,
  threads: ReadonlyMap<ThreadId, string>,
  after?: ThreadId,
) {
  using db = openCatalog(stateDir);
  const cursor: unknown = after?.startsWith("motion:") ? JSON.parse(after.slice(7)) : ["", "", ""];
  if (
    !Array.isArray(cursor) ||
    cursor.length !== 3 ||
    !cursor.every((value) => typeof value === "string")
  )
    throw new Error("Invalid Motion cursor");
  const [date = "", id = "", video = ""] = cursor;
  const rows = db
    .prepare(`
    SELECT v.*, (SELECT count(*) FROM motion_videos x WHERE x.thread_id=v.thread_id AND x.video_id=v.video_id) AS total
    FROM motion_videos v INDEXED BY motion_recent
    WHERE v.thread_id IN (SELECT value FROM json_each(?))
      AND (?='' OR json_extract(v.summary,'$.updatedAt') < ? OR
        (json_extract(v.summary,'$.updatedAt') = ? AND (v.thread_id,v.video_id) > (?,?)))
      AND v.revision_id=(SELECT x.revision_id FROM motion_videos x
        WHERE x.thread_id=v.thread_id AND x.video_id=v.video_id
        ORDER BY json_extract(x.summary,'$.updatedAt') DESC,x.revision_id LIMIT 1)
    ORDER BY json_extract(v.summary,'$.updatedAt') DESC,v.thread_id,v.video_id LIMIT 25
  `)
    .all(JSON.stringify([...threads.keys()]), date, date, date, id, video);
  const items = rows.slice(0, 24).map((row) => {
    const threadId = ThreadId.make(String(row.thread_id));
    const latest = decode(JSON.parse(String(row.summary)));
    return {
      threadId,
      conversation: threads.get(threadId) || threadId,
      versionCount: Number(row.total),
      video: { id: latest.videoId, title: latest.title, versions: [latest] },
    };
  });
  const last = items.at(-1);
  const next =
    rows.length > 24 && last
      ? ThreadId.make(
          "motion:" +
            JSON.stringify([last.video.versions[0]!.updatedAt, last.threadId, last.video.id]),
        )
      : undefined;
  return { type: "videoLibrary" as const, items, ...(next && { next }) };
}

export function updateMotionVideoIndex(
  stateDir: string,
  threadId: string,
  entries: readonly MotionVideoVersionSummary[] | undefined,
): MotionVideoVersionSummary[] {
  using database = openCatalog(stateDir);
  if (entries !== undefined) {
    const insert = database.prepare("INSERT INTO motion_videos VALUES (?, ?, ?, ?)");
    database.exec("BEGIN IMMEDIATE");
    try {
      database.prepare("DELETE FROM motion_videos WHERE thread_id = ?").run(threadId);
      for (const item of entries) {
        insert.run(threadId, item.videoId, item.videoRevisionId, JSON.stringify(item));
      }
      database.prepare("INSERT OR REPLACE INTO motion_checked VALUES (?,NULL)").run(threadId);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    return [...entries];
  }
  return database
    .prepare("SELECT summary FROM motion_videos WHERE thread_id = ?")
    .all(threadId)
    .flatMap(({ summary }) => {
      if (typeof summary !== "string") return [];
      try {
        return [{ ...decode(JSON.parse(summary)), status: "unavailable" as const }];
      } catch {
        return [];
      }
    });
}
