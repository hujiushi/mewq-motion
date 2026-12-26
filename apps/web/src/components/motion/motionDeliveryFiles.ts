import { validMotionExportTitle } from "@t3tools/contracts";

import { randomUUID } from "../../lib/utils";

export type DeliveryFile = {
  name: "video.mp4" | "cover.png" | "publishing-copy.txt";
  refresh: () => Promise<string | null>;
};

type DirectoryPicker = (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;

export function deliveryDirectoryPicker(): DirectoryPicker | undefined {
  const { showDirectoryPicker } = window as Window & { showDirectoryPicker?: DirectoryPicker };
  return typeof showDirectoryPicker === "function" && "FileSystemWritableFileStream" in window
    ? showDirectoryPicker.bind(window)
    : undefined;
}

async function streamDeliveryFile(directory: FileSystemDirectoryHandle, file: DeliveryFile) {
  const url = await file.refresh();
  if (!url) throw new Error("The delivery file is unavailable.");
  const handle = await directory.getFileHandle(file.name, { create: true });
  const response = await fetch(url);
  const stream = response.body;
  if (!response.ok || !stream || response.headers.get("content-type")?.startsWith("text/html")) {
    await stream?.cancel().catch(() => {});
    throw new Error("The delivery file could not be read.");
  }

  try {
    const writable = await handle.createWritable();
    await stream.pipeTo(writable);
  } catch (error) {
    await stream.cancel().catch(() => {});
    throw error;
  }
}

export async function saveMotionDeliveryFolder(
  parent: FileSystemDirectoryHandle,
  title: string,
  files: readonly DeliveryFile[],
) {
  const name = `${validMotionExportTitle(title) ?? "MewQ"} - ${randomUUID()}`;
  const directory = await parent.getDirectoryHandle(name, { create: true });
  try {
    for (const file of files) await streamDeliveryFile(directory, file);
  } catch (error) {
    await parent.removeEntry(name, { recursive: true }).catch(() => {});
    throw error;
  }
  return name;
}
