// @effect-diagnostics nodeBuiltinImport:off -- Storage uses canonical paths and atomic local renames.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  motionSessionDirectory,
  scopeMotionWorkspace,
  unwrapMotionWorkspace,
} from "@t3tools/shared/motionPaths";

const digest = (value: string) =>
  NodeCrypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
const registry = (stateDir: string) => NodePath.join(stateDir, "motion-storage");
const binding = (stateDir: string, root: string, threadId: string) =>
  NodePath.join(registry(stateDir), digest(JSON.stringify([root, threadId])) + ".json");

export async function motionStat(path: string) {
  try {
    return await NodeFSP.lstat(path);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}

async function registryValue(path: string): Promise<string | null> {
  const info = await motionStat(path);
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8192) {
    throw new Error("The Motion storage setting is invalid.");
  }
  const value: unknown = JSON.parse(await NodeFSP.readFile(path, "utf8"));
  if (value === null || (typeof value === "string" && NodePath.isAbsolute(value))) return value;
  throw new Error("The Motion storage setting is invalid.");
}

async function writeRegistry(file: string, value: string | null) {
  await NodeFSP.mkdir(NodePath.dirname(file), { recursive: true });
  const temporary = file + "." + NodeCrypto.randomUUID();
  await NodeFSP.writeFile(temporary, JSON.stringify(value), { flag: "wx" });
  try {
    await NodeFSP.rename(temporary, file);
  } finally {
    await NodeFSP.unlink(temporary).catch(() => {});
  }
}

export function readMotionStorageDefault(stateDir?: string) {
  return stateDir
    ? registryValue(NodePath.join(registry(stateDir), "default.json"))
    : Promise.resolve(null);
}

async function canonicalDirectory(directory: string) {
  if (!NodePath.isAbsolute(directory))
    throw new Error("Choose an absolute Motion storage directory.");
  const target = await NodeFSP.realpath(directory);
  if (!(await NodeFSP.stat(target)).isDirectory())
    throw new Error("Select a folder for Motion works.");
  await NodeFSP.access(target, NodeFS.constants.W_OK);
  return target;
}

export async function setMotionStorageDefault(
  stateDir: string | undefined,
  directory: string | null,
) {
  if (!stateDir) throw new Error("Motion storage settings are unavailable on this host.");
  const selected = directory === null ? null : await canonicalDirectory(directory);
  await writeRegistry(NodePath.join(registry(stateDir), "default.json"), selected);
  return selected;
}

function customRoot(directory: string, root: string) {
  return NodePath.join(directory, "MewQ Motion", digest(root));
}

async function regularDirectories(root: string, relative: string, create: boolean) {
  let path = root;
  for (const part of relative.split("/")) {
    path = NodePath.join(path, part);
    if (create) {
      await NodeFSP.mkdir(path).catch(async (error: unknown) => {
        if (!(await motionStat(path))) throw error;
      });
    }
    const info = await motionStat(path);
    if (!info) return undefined;
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error("Expected a regular Motion workspace directory.");
  }
  return path;
}

export async function resolveMotionStorage(
  root: string,
  threadId: string | undefined,
  create: boolean,
  stateDir?: string,
) {
  const relative = threadId ? motionSessionDirectory(threadId) : ".mewq-motion";
  const base = threadId ? unwrapMotionWorkspace(threadId) : undefined;
  const session = base ? motionSessionDirectory(base.threadId) : relative;
  const file = base && stateDir ? binding(stateDir, root, base.threadId) : undefined;
  const selected = file ? await registryValue(file) : null;
  const localPath = NodePath.join(root, session);
  const isLocal = !selected && (await motionStat(localPath)) !== undefined;
  const defaultRoot =
    !selected && !isLocal && create && file ? await readMotionStorageDefault(stateDir) : null;
  const directory = selected ?? defaultRoot;
  const storageRoot = directory ? customRoot(directory, root) : root;
  const path = NodePath.join(storageRoot, relative);
  if (
    directory &&
    (!(await motionStat(directory))?.isDirectory() ||
      (await NodeFSP.realpath(directory)) !== directory)
  ) {
    return { storageRoot, path, workspace: undefined, custom: true, available: false };
  }
  if (directory) {
    const parent = await regularDirectories(
      directory,
      `MewQ Motion/${digest(root)}`,
      create && !selected,
    );
    if (!parent)
      return { storageRoot, path, workspace: undefined, custom: true, available: !selected };
  }
  const boundSession = selected ? await regularDirectories(storageRoot, session, false) : undefined;
  const workspace = await regularDirectories(
    storageRoot,
    relative,
    create && (!selected || !!boundSession),
  );
  if (defaultRoot && file && workspace) await writeRegistry(file, defaultRoot);
  return {
    storageRoot,
    path,
    workspace,
    custom: directory !== null,
    available: !selected || (base?.target ? boundSession !== undefined : workspace !== undefined),
  };
}

async function fileHash(path: string) {
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function copyVerified(source: string, target: string): Promise<void> {
  for (const entry of await NodeFSP.readdir(source, { withFileTypes: true })) {
    const from = NodePath.join(source, entry.name);
    const to = NodePath.join(target, entry.name);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      await NodeFSP.mkdir(to);
      await copyVerified(from, to);
    } else if (entry.isFile() && !entry.isSymbolicLink()) {
      await NodeFSP.copyFile(from, to, NodeFS.constants.COPYFILE_EXCL);
      if ((await fileHash(from)) !== (await fileHash(to)))
        throw new Error("A Motion media copy failed verification.");
    } else {
      throw new Error("The Motion workspace contains an unsupported file.");
    }
  }
}

export async function moveMotionStorage(
  root: string,
  threadId: string,
  directory: string | null,
  stateDir?: string,
) {
  if (!stateDir) throw new Error("Motion storage settings are unavailable on this host.");
  const source = await resolveMotionStorage(root, threadId, false, stateDir);
  const selected = directory === null ? null : await canonicalDirectory(directory);
  const targetRoot = selected ? customRoot(selected, root) : root;
  if (!source.workspace) {
    const parent = selected
      ? await regularDirectories(selected, `MewQ Motion/${digest(root)}`, false)
      : root;
    const candidate =
      parent && (await regularDirectories(parent, motionSessionDirectory(threadId), false));
    if (!candidate)
      throw new Error(
        "The selected directory does not contain this conversation's video workspace.",
      );
    if (
      !(await motionStat(NodePath.join(candidate, "motion.json")))?.isFile() &&
      !(await motionStat(NodePath.join(candidate, "videos")))?.isDirectory()
    )
      throw new Error("The selected directory does not contain a recognized video workspace.");
    await writeRegistry(binding(stateDir, root, threadId), selected);
    return;
  }
  if (targetRoot === source.storageRoot) return;
  if (selected) await regularDirectories(selected, `MewQ Motion/${digest(root)}`, true);
  const id = motionSessionDirectory(threadId).split("/").at(-1)!;
  const parent = (await regularDirectories(targetRoot, ".mewq-motion/sessions", true))!;
  const destination = NodePath.join(parent, id);
  if (await motionStat(destination))
    throw new Error("That folder already holds a copy of this Motion work.");
  const temporary = await NodeFSP.mkdtemp(NodePath.join(parent, ".transfer-"));
  try {
    await copyVerified(source.workspace, temporary);
    await NodeFSP.rename(temporary, destination);
    await writeRegistry(binding(stateDir, root, threadId), selected);
  } finally {
    await NodeFSP.rm(temporary, { recursive: true, force: true });
  }
}

export async function motionMediaPath(
  root: string,
  threadId: string,
  requestedPath: string,
  stateDir?: string,
) {
  const prefix = motionSessionDirectory(threadId) + "/";
  if (!requestedPath.startsWith(prefix)) return undefined;
  const match =
    /^(?:videos\/([a-z0-9-]{1,64})\/([a-z0-9-]{1,64})\/)?renders\/([a-z0-9-]+\.(?:mp4|m4a|jpg)|cover-[0-9a-f]{32}\.png|copy-[0-9a-f]{32}\.txt)$/.exec(
      requestedPath.slice(prefix.length),
    );
  if (!match) return undefined;
  const key =
    match[1] && match[2]
      ? scopeMotionWorkspace(threadId, { videoId: match[1], videoRevisionId: match[2] })
      : threadId;
  if (key === threadId && match[1]) return undefined;
  const location = await resolveMotionStorage(await NodeFSP.realpath(root), key, false, stateDir);
  if (!location.workspace || !location.available) return undefined;
  const directory = await regularDirectories(location.workspace, "renders", false);
  if (!directory) return undefined;
  const path = NodePath.join(directory, match[3]!);
  const info = await motionStat(path);
  return info?.isFile() && !info.isSymbolicLink() ? path : undefined;
}
