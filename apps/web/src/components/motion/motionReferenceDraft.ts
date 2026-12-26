import type { Shot } from "./motionReference";

export interface ReferenceDraft {
  sessionId?: string;
  source: File;
  rows: Shot[];
  files: readonly File[];
  attachSource: boolean;
  subject: string;
  effects: readonly string[];
}

const storeName = "drafts";
let opening: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("mewq:reference-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = undefined;
    throw error;
  }));
}

// A pending save must already be visible when a route unmounts and immediately reopens.
// On quota errors retain the current draft (or deletion) until a later successful write.
interface DraftWrite {
  draft: ReferenceDraft | undefined;
  write?: Promise<void>;
}
const pending = new Map<string, DraftWrite>();

function completed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readReferenceDraft(key: string): Promise<ReferenceDraft | undefined> {
  const local = pending.get(key);
  if (local) return local.draft;
  const db = await openDatabase();
  const transaction = db.transaction(storeName);
  const store = transaction.objectStore(storeName);
  const options = store.get([key, "options"]);
  const media = store.get([key, "media"]);
  const shots = store.get([key, "shots"]);
  await completed(transaction);
  const latest = pending.get(key);
  if (latest) return latest.draft;
  if (!options.result || !(media.result?.source instanceof File) || !Array.isArray(shots.result))
    return;
  return { ...options.result, ...media.result, rows: shots.result };
}

export function saveReferenceDraft(
  key: string,
  draft: ReferenceDraft | undefined,
  previous?: ReferenceDraft,
) {
  const prior = pending.get(key);
  if (prior?.write) {
    prior.draft = draft;
    return prior.write;
  }
  const entry: DraftWrite = { draft };
  pending.set(key, entry);
  entry.write = flush(key, entry, prior ? undefined : previous);
  return entry.write;
}

// While a large file is being stored keep only the most recent edit, including a deletion.
async function flush(key: string, entry: DraftWrite, previous?: ReferenceDraft) {
  for (;;) {
    const current = entry.draft;
    try {
      await persist(key, current, previous);
      previous = current;
    } catch (error) {
      if (entry.draft === current) {
        delete entry.write;
        throw error;
      }
      previous = undefined;
      continue;
    }
    if (entry.draft === current) {
      pending.delete(key);
      return;
    }
  }
}

async function persist(key: string, draft: ReferenceDraft | undefined, previous?: ReferenceDraft) {
  const db = await openDatabase();
  const transaction = db.transaction(storeName, "readwrite");
  const store = transaction.objectStore(storeName);
  if (!draft) {
    store.delete([key, "options"]);
    store.delete([key, "media"]);
    store.delete([key, "shots"]);
  } else {
    // A keystroke should never copy a video or hundreds of shot thumbnails.
    const { source, files, rows, ...options } = draft;
    if (previous?.source !== source || previous.files !== files)
      store.put({ source, files }, [key, "media"]);
    if (previous?.rows !== rows) store.put(rows, [key, "shots"]);
    store.put(options, [key, "options"]);
  }
  await completed(transaction);
}
