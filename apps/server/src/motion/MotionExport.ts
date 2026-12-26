// @effect-diagnostics nodeBuiltinImport:off -- FFmpeg progress and abortable file streams run on the Motion host.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import * as NodeStreamPromises from "node:stream/promises";
import { MotionExportJob, type MotionExportProgress } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { motionToolExecutable } from "./MotionToolchain.ts";

type ExportedFile = Omit<Extract<MotionExportJob, { status: "completed" }>, "id" | "status">;

export interface MotionExportRun {
  signal: AbortSignal;
  beforePublish?: (file: ExportedFile, checksum: string) => Promise<void>;
  progress: (progress: MotionExportProgress) => void;
}

interface JobEntry {
  state: MotionExportJob;
  controller: AbortController;
  version: string;
  ready: Promise<void>;
  completion: Promise<MotionExportJob>;
}

const MAX_ACTIVE_EXPORTS = 2;
const MAX_RECENT_EXPORTS = 64;
const jobs = new Map<string, JobEntry>();
const jobScope = (cwd: string, threadId: string) => JSON.stringify([cwd, threadId]);

function journalPath(stateDir: string, key: string) {
  const hash = NodeCrypto.createHash("sha256").update(key).digest("hex");
  return NodePath.join(stateDir, "motion-exports", hash + ".json");
}

const journalSchema = Schema.Struct({
  version: Schema.String,
  state: MotionExportJob,
  checksum: Schema.optionalKey(Schema.String),
});

export async function startMotionExport(
  cwd: string,
  threadId: string,
  run: (job: MotionExportRun) => Promise<ExportedFile>,
  input: { version: string; target: string; stateDir?: string },
): Promise<MotionExportJob> {
  const key = jobScope(cwd, threadId);
  const current = jobs.get(key);
  if (current?.state.status === "running") {
    if (current.version !== input.version)
      throw new Error("Another export is running for this video version.");
    await current.ready;
    return current.state;
  }
  if (
    [...jobs.values()].filter(({ state }) => state.status === "running").length >=
    MAX_ACTIVE_EXPORTS
  )
    throw new Error("Wait for an active Motion export to finish before starting another.");
  const id = NodeCrypto.randomUUID();
  const controller = new AbortController();
  const initial: MotionExportJob = { id, status: "running", progress: { phase: "queued" } };
  const journal = input.stateDir && journalPath(input.stateDir, key);
  let checksum: string | undefined;
  async function persist(state: MotionExportJob) {
    if (!journal) return;
    const temp = journal + "." + id;
    await NodeFSP.mkdir(NodePath.dirname(journal), { recursive: true });
    await NodeFSP.writeFile(
      temp,
      JSON.stringify({ version: input.version, target: input.target, state, checksum }),
      { mode: 0o600, flush: true },
    );
    await NodeFSP.rename(temp, journal);
  }
  const ready = persist(initial);
  const entry: JobEntry = {
    state: initial,
    controller,
    version: input.version,
    ready,
    completion: ready.then(
      async () => {
        try {
          const output = await run({
            signal: controller.signal,
            progress: (progress) => {
              entry.state = { id, status: "running", progress };
            },
            // Persist the candidate before the atomic link so a crash after publication is recoverable.
            beforePublish: async (file, hash) => {
              checksum = hash;
              await persist({ id, status: "completed", ...file });
            },
          });
          entry.state = { id, status: "completed", ...output };
        } catch (error) {
          const failed: MotionExportJob = controller.signal.aborted
            ? { id, status: "cancelled" }
            : {
                id,
                status: "failed",
                error: (error instanceof Error ? error.message : String(error)).slice(0, 4_000),
              };
          await persist(failed).catch(() => undefined);
          entry.state = failed;
        }
        return entry.state;
      },
      (error: unknown) => {
        jobs.delete(key);
        return { id, status: "failed" as const, error: String(error) };
      },
    ),
  };
  jobs.delete(key);
  jobs.set(key, entry);
  for (const [older, job] of jobs) {
    if (jobs.size <= MAX_RECENT_EXPORTS) break;
    if (job.state.status !== "running") jobs.delete(older);
  }
  await ready;
  return initial;
}

export async function recoverMotionExport(
  stateDir: string,
  cwd: string,
  threadId: string,
  id?: string,
): Promise<MotionExportJob | null> {
  const path = journalPath(stateDir, jobScope(cwd, threadId));
  const raw = await NodeFSP.readFile(path, "utf8").catch((error: unknown) => {
    if (fileErrorCode(error) === "ENOENT") return null;
    throw error;
  });
  if (!raw) return null;
  const { state, checksum } = Schema.decodeSync(Schema.fromJsonString(journalSchema))(raw);
  if (id && state.id !== id) return null;
  if (state.status === "cancelled" || state.status === "failed") return state;
  if (state.status === "completed" && checksum && state.bytes > 0) {
    const valid = await verifyPublishedFile(state.filePath, state.bytes, checksum).catch(
      () => false,
    );
    if (valid) return state;
  }
  return {
    id: state.id,
    status: "failed",
    error: "The export session ended. Start the export again.",
  };
}

async function verifyPublishedFile(path: string, bytes: number, checksum: string) {
  const info = await NodeFSP.lstat(path);
  if (!info.isFile() || info.size !== bytes) return false;
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  return hash.digest("hex") === checksum;
}

export async function readMotionExport(
  cwd: string,
  threadId: string,
  id?: string,
  stateDir?: string,
) {
  const entry = jobs.get(jobScope(cwd, threadId));
  if (entry) return !id || entry.state.id === id ? entry.state : null;
  return stateDir ? recoverMotionExport(stateDir, cwd, threadId, id) : null;
}

export function cancelMotionExport(cwd: string, threadId: string, id: string) {
  const entry = jobs.get(jobScope(cwd, threadId));
  if (!entry || entry.state.id !== id) return null;
  if (entry.state.status === "running") {
    entry.controller.abort();
  }
  return entry.state;
}

export function waitForMotionExport(cwd: string, threadId: string, id: string) {
  const entry = jobs.get(jobScope(cwd, threadId));
  return entry?.state.id === id ? entry.completion : Promise.resolve(null);
}

export async function encodeMotionExport(
  args: string[],
  cwd: string,
  duration: number,
  job: MotionExportRun,
) {
  const total = Math.round(duration * 1_000_000);
  job.progress({ phase: "encoding", completed: 0, total });
  job.signal.throwIfAborted();
  const child = NodeChildProcess.spawn(
    motionToolExecutable("ffmpeg"),
    ["-progress", "pipe:1", "-nostats", "-stats_period", "0.25", ...args],
    {
      cwd,
      signal: job.signal,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let last = 0;
  let stderr = "";
  let remaining = "";
  child.stdout.setEncoding("utf8").on("data", (value: string) => {
    const lines = (remaining + value).split(/\r?\n/);
    remaining = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("out_time_us=")) continue;
      const position = Number(line.slice(12));
      if (Number.isFinite(position) && position > last) {
        last = Math.min(position, total);
        job.progress({ phase: "encoding", completed: last, total });
      }
    }
  });
  child.stderr.setEncoding("utf8").on("data", (value: string) => {
    stderr = (stderr + value).slice(-4000);
  });
  await new Promise<void>((resolve, reject) => {
    let error: Error | undefined;
    child.once("error", (cause) => {
      error = cause;
    });
    child.once("close", (code) => {
      if (error) reject(error);
      else if (code !== 0) reject(new Error(stderr.trim() || "Video encoding failed."));
      else resolve();
    });
  });
}

export async function saveMotionExport(
  source: string,
  directory: string,
  title: string,
  job: MotionExportRun,
  metadata?: Pick<ExportedFile, "relativePath" | "quality">,
): Promise<Omit<ExportedFile, "relativePath">> {
  const { size } = await NodeFSP.stat(source);
  await using draft = await NodeFSP.mkdtempDisposable(NodePath.join(directory, ".mewq-export-"));
  const staged = NodePath.join(draft.path, "video");
  const hash = NodeCrypto.createHash("sha256");
  let copied = 0;
  const count = new NodeStream.Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      copied += chunk.length;
      job.progress({ phase: "saving", completed: copied, total: size });
      callback(null, chunk);
    },
  });
  job.progress({ phase: "saving", completed: 0, total: size });
  await NodeStreamPromises.pipeline(
    NodeFS.createReadStream(source),
    count,
    NodeFS.createWriteStream(staged),
    { signal: job.signal },
  );
  if (!size || copied !== size) throw new Error("Video export did not produce a saved file.");
  const checksum = hash.digest("hex");
  for (let suffix = 1; suffix <= 999; suffix++) {
    job.signal.throwIfAborted();
    const fileName = `${title}${suffix === 1 ? "" : ` (${suffix})`}.mp4`;
    const filePath = NodePath.join(directory, fileName);
    if (
      await NodeFSP.lstat(filePath).catch((error: unknown) => {
        if (fileErrorCode(error) !== "ENOENT") throw error;
        return null;
      })
    )
      continue;
    if (metadata)
      await job.beforePublish?.({ ...metadata, fileName, filePath, bytes: size }, checksum);
    job.signal.throwIfAborted();
    if (await publishExport(staged, filePath, job.signal))
      return { fileName, filePath, bytes: size };
  }
  throw new Error("Too many exports use this name. Choose another file name.");
}

function fileErrorCode(cause: unknown) {
  return typeof cause === "object" && cause && "code" in cause ? cause.code : undefined;
}

async function publishExport(staged: string, filePath: string, signal: AbortSignal) {
  try {
    await NodeFSP.link(staged, filePath);
    return true;
  } catch (error) {
    const code = fileErrorCode(error);
    if (code === "EEXIST") return false;
    if (
      code !== "EPERM" &&
      code !== "ENOTSUP" &&
      code !== "EOPNOTSUPP" &&
      code !== "EXDEV" &&
      code !== "ENOSYS"
    )
      throw error;
  }
  // FAT volumes have no hard links. Reserve the name before renaming the completed file.
  const reservation = await NodeFSP.open(filePath, "wx").catch((error: unknown) => {
    if (fileErrorCode(error) === "EEXIST") return null;
    throw error;
  });
  if (!reservation) return false;
  const identity = await reservation.stat({ bigint: true }).finally(() => reservation.close());
  const stillReserved = async () => {
    const current = await NodeFSP.lstat(filePath, { bigint: true }).catch(() => null);
    return (
      current?.isFile() === true &&
      current.dev === identity.dev &&
      current.ino === identity.ino &&
      current.size === 0n
    );
  };
  try {
    signal.throwIfAborted();
    if (!(await stillReserved())) return false;
    await NodeFSP.rename(staged, filePath);
    return true;
  } catch (error) {
    if (await stillReserved()) await NodeFSP.unlink(filePath).catch(() => undefined);
    throw error;
  }
}
