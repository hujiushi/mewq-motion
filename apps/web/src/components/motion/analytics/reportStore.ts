import { publication, rowId, type Reports, type ReportRow, type VideoLink } from "./analyticsModel";

export type Change =
  | { kind: "save"; rows: readonly ReportRow[] }
  | { kind: "delete"; row: ReportRow }
  | { kind: "link"; row: ReportRow; link: VideoLink | null }
  | { kind: "clear" };

export function reports(change?: Change): Promise<Reports> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("mewq-creator-analytics", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("rows");
      open.result.createObjectStore("links");
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["rows", "links"], change ? "readwrite" : "readonly");
      const rows = tx.objectStore("rows");
      const links = tx.objectStore("links");
      tx.onabort = () => reject(tx.error);
      db.close();
      if (change?.kind === "clear") {
        rows.clear();
        links.clear();
      }
      if (change?.kind === "save") for (const row of change.rows) rows.put(row, rowId(row));
      if (change?.kind === "delete") {
        const prefix = publication(change.row);
        rows.delete(rowId(change.row));
        const remaining = rows.count(IDBKeyRange.bound(prefix, prefix + "\uffff"));
        remaining.onsuccess = () => {
          if (!remaining.result) links.delete(prefix);
        };
      }
      if (change?.kind === "link") {
        const id = publication(change.row);
        if (change.link) links.put(change.link, id);
        else links.delete(id);
      }
      const records = rows.getAll();
      const associations = new Map<string, VideoLink>();
      records.onsuccess = () => {
        const keys = links.getAllKeys();
        const values = links.getAll();
        values.onsuccess = () =>
          keys.result.forEach((key, index) =>
            associations.set(String(key), values.result[index] as VideoLink),
          );
      };
      tx.oncomplete = () => {
        const result: ReportRow[] = records.result;
        result.sort((a, b) => b.date.localeCompare(a.date));
        resolve({
          rows: result,
          links: associations,
        });
      };
    };
  });
}
