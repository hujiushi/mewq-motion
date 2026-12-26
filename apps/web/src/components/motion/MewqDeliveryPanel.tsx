import type { MotionDeliveryJob, MotionDeliveryPart, ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ClipboardIcon, DownloadIcon, FolderOpenIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { useAssetUrlRefresh, useAssetUrlState } from "../../assets/assetUrls";
import { downloadMedia } from "../media/mediaContent";
import { Button } from "../ui/button";
import {
  deliveryDirectoryPicker,
  saveMotionDeliveryFolder,
  type DeliveryFile,
} from "./motionDeliveryFiles";

function useDeliveryFile(
  threadRef: ScopedThreadRef,
  path: string | undefined,
  name: DeliveryFile["name"],
): DeliveryFile {
  return {
    name,
    refresh: useAssetUrlRefresh(
      threadRef.environmentId,
      path
        ? {
            _tag: "media-file",
            threadId: threadRef.threadId,
            path,
            disposition: "attachment",
            downloadName: name,
          }
        : null,
    ),
  };
}

function Download({ file, children }: { file: DeliveryFile; children: React.ReactNode }) {
  const gt = useGT();
  const [state, setState] = useState<"idle" | "downloading" | "failed">("idle");

  async function download() {
    setState("downloading");
    try {
      const url = await file.refresh();
      if (!url) {
        setState("failed");
        return;
      }
      if (window.desktopBridge) await downloadMedia(url, file.name);
      else {
        const link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        link.click();
      }
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <Button
      size="compact"
      variant="outline"
      disabled={state === "downloading"}
      aria-invalid={state === "failed"}
      title={state === "failed" ? gt("The file could not be downloaded. Try again.") : undefined}
      onClick={() => void download()}
    >
      <DownloadIcon />
      {state === "failed" ? <T>Try download again</T> : children}
    </Button>
  );
}

export function MewqDeliveryPanel({
  job,
  source,
  threadRef,
  onRetry,
  onRevise,
  disabled = false,
}: {
  job: MotionDeliveryJob | null;
  source?: Pick<MotionDeliveryJob["source"], "relativePath" | "title"> | undefined;
  threadRef: ScopedThreadRef;
  onRetry?: (() => void) | undefined;
  onRevise?: ((part: MotionDeliveryPart) => void) | undefined;
  disabled?: boolean;
}) {
  const gt = useGT();
  const [copyResult, setCopyResult] = useState<{ id: string; copied: boolean }>();
  const [folderSave, setFolderSave] = useState<
    { status: "idle" | "saving" | "failed" } | { status: "saved"; folder: string }
  >({ status: "idle" });
  const cover = job?.cover?.status === "completed" ? job.cover : null;
  const copy = job?.copy?.status === "completed" ? job.copy : null;
  const videoFile = useDeliveryFile(threadRef, source?.relativePath, "video.mp4");
  const coverFile = useDeliveryFile(threadRef, cover?.relativePath, "cover.png");
  const copyFile = useDeliveryFile(threadRef, copy?.relativePath, "publishing-copy.txt");
  const coverAsset = useAssetUrlState(
    threadRef.environmentId,
    cover ? { _tag: "media-file", threadId: threadRef.threadId, path: cover.relativePath } : null,
  );
  const coverUrl = coverAsset._tag === "Success" ? coverAsset.url : null;
  if (!source) return null;
  const running = job?.status === "running";
  const failed = job?.status === "failed" || job?.status === "partial";
  const copied = copyResult?.id === job?.id ? copyResult : undefined;
  const pickDirectory = deliveryDirectoryPicker();

  async function saveFolder() {
    if (!pickDirectory || !source || folderSave.status === "saving") return;
    setFolderSave({ status: "saving" });
    let destination: FileSystemDirectoryHandle;
    try {
      destination = await pickDirectory({ mode: "readwrite" });
    } catch (error) {
      setFolderSave({
        status: error instanceof DOMException && error.name === "AbortError" ? "idle" : "failed",
      });
      return;
    }
    try {
      const files = [videoFile, ...(cover ? [coverFile] : []), ...(copy ? [copyFile] : [])];
      const folder = await saveMotionDeliveryFolder(destination, source.title, files);
      setFolderSave({ status: "saved", folder });
    } catch {
      setFolderSave({ status: "failed" });
    }
  }

  async function copyText() {
    if (!job || !copy) return;
    const { title, summary, platformCopy } = copy.content;
    const copied = navigator.clipboard
      ? await navigator.clipboard.writeText([title, summary, platformCopy].join("\n\n")).then(
          () => true,
          () => false,
        )
      : false;
    setCopyResult({ id: job.id, copied });
  }

  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-2 rounded-lg border border-border bg-muted/25 p-3">
        <h3 className="wrap-anywhere font-medium">{source.title}</h3>
        <p className="wrap-anywhere text-xs text-muted-foreground" dir="ltr">
          {source.relativePath}
        </p>
        <div className="flex flex-wrap gap-2">
          <Download file={videoFile}>
            <T>Video MP4</T>
          </Download>
          {pickDirectory && !running && (cover || copy) ? (
            <Button
              size="compact"
              variant="motion"
              disabled={folderSave.status === "saving"}
              onClick={() => void saveFolder()}
            >
              <FolderOpenIcon />
              {folderSave.status === "saving" ? (
                <T>Saving delivery files…</T>
              ) : (
                <T>Save delivery folder</T>
              )}
            </Button>
          ) : null}
        </div>
        {folderSave.status === "saved" ? (
          <p role="status" className="wrap-anywhere text-xs text-muted-foreground">
            {gt("Saved to {folder}", { folder: folderSave.folder })}
          </p>
        ) : null}
        {folderSave.status === "failed" ? (
          <p role="alert" className="text-xs text-destructive">
            <T>Could not save the delivery folder. Try again or download the files individually.</T>
          </p>
        ) : null}
        {running ? (
          <p role="status" className="text-xs text-muted-foreground">
            <T>Preparing publishing extras…</T>
          </p>
        ) : null}
      </div>
      {job?.cover ? (
        <section className="grid gap-3 rounded-lg border border-border bg-muted/25 p-3">
          <h4 className="font-medium">
            <T>Cover image</T>
          </h4>
          {cover ? (
            <figure className="space-y-1.5">
              {coverUrl ? (
                <img
                  className="max-h-48 rounded-md object-contain"
                  src={coverUrl}
                  alt={gt("Generated cover")}
                />
              ) : null}
              <figcaption className="text-xs text-muted-foreground">
                {cover.origin === "frame"
                  ? gt("Cover · {ratio} · Video frame", { ratio: cover.ratio })
                  : gt("Cover · {ratio}", { ratio: cover.ratio })}
              </figcaption>
            </figure>
          ) : job.cover.status === "failed" ? (
            <p role="status" className="text-xs text-muted-foreground">
              <T>The cover could not be generated.</T>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {cover ? (
              <Download file={coverFile}>
                <T>Cover PNG</T>
              </Download>
            ) : null}
            {onRevise && !running ? (
              <>
                <Button
                  size="compact"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onRevise("image")}
                >
                  {cover ? <T>Redo cover image</T> : <T>Retry cover</T>}
                </Button>
                {cover ? (
                  <Button
                    size="compact"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => onRevise("layout")}
                  >
                    <T>Redo cover layout</T>
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : null}
      {job?.copy ? (
        <section className="grid gap-3 rounded-lg border border-border bg-muted/25 p-3">
          <h4 className="font-medium">
            <T>Publishing copy</T>
          </h4>
          {copy ? (
            <div className="space-y-2 rounded-md bg-background/70 p-2.5 wrap-anywhere">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h5 className="font-semibold">{copy.content.title}</h5>
                {copy.origin === "draft" ? (
                  <span className="text-xs text-muted-foreground">
                    <T>Draft from storyboard</T>
                  </span>
                ) : null}
              </div>
              <p>{copy.content.summary}</p>
              <p className="whitespace-pre-wrap text-muted-foreground">
                {copy.content.platformCopy}
              </p>
            </div>
          ) : job.copy.status === "failed" ? (
            <p role="status" className="text-xs text-muted-foreground">
              <T>The publishing copy could not be saved.</T>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {copy ? (
              <>
                <Download file={copyFile}>
                  <T>Copy TXT</T>
                </Download>
                <Button size="compact" variant="outline" onClick={() => void copyText()}>
                  <ClipboardIcon />
                  {copied?.copied ? <T>Copied</T> : <T>Copy publishing text</T>}
                </Button>
              </>
            ) : null}
            {onRevise && !running ? (
              <Button
                size="compact"
                variant="outline"
                disabled={disabled}
                onClick={() => onRevise("copy")}
              >
                {copy ? <T>Rewrite publishing copy</T> : <T>Retry publishing copy</T>}
              </Button>
            ) : null}
          </div>
          {copied?.copied === false ? (
            <p role="status">
              <T>Use the TXT download to save the publishing copy.</T>
            </p>
          ) : null}
        </section>
      ) : null}
      {onRetry && job && !running ? (
        <div className="flex flex-wrap gap-2">
          <Button size="compact" variant="ghost" disabled={disabled} onClick={onRetry}>
            <RotateCcwIcon />
            {failed ? <T>Retry publishing extras</T> : <T>Regenerate publishing extras</T>}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
