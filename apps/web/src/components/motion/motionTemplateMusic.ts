import type { EnvironmentId } from "@t3tools/contracts";
import type { MotionTemplateId } from "@t3tools/shared/motionTemplates";

const databaseName = "mewq:template-music";
const storeName = "soundtracks";
let opening: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        opening = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = undefined;
    throw error;
  }));
}

async function withMusicStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A> | void,
): Promise<A | undefined> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, mode);
  const request = use(transaction.objectStore(storeName));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function readMotionTemplateMusic(
  environment: EnvironmentId,
  template: MotionTemplateId,
): Promise<File | null> {
  const saved: unknown = await withMusicStore("readonly", (store) =>
    store.get([environment, template]),
  );
  return saved instanceof File ? saved : null;
}

export async function saveMotionTemplateMusic(
  environment: EnvironmentId,
  template: MotionTemplateId,
  file: File | null,
) {
  const key = [environment, template];
  await withMusicStore("readwrite", (store) => {
    if (file) store.put(file, key);
    else store.delete(key);
  });
}
