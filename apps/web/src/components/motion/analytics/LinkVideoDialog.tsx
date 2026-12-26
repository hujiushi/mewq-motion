import { T, useGT } from "gt-react";
import { CheckIcon, FilmIcon, UnlinkIcon } from "lucide-react";
import { useState } from "react";
import { useEnvironments } from "../../../state/environments";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { useVideoLibrary } from "../useVideoLibrary";
import type { VideoLink } from "./analyticsModel";

export function LinkVideoDialog({
  title,
  current,
  onLink,
  onClose,
}: {
  title: string;
  current: VideoLink | null;
  onLink: (link: VideoLink | null) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const { videos, load, pending, failed, incomplete, hasMore } = useVideoLibrary();
  const { environments } = useEnvironments();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const published = title.trim().toLocaleLowerCase();
  const labels = new Map(environments.map((host) => [host.environmentId, host.label]));
  const matches = videos
    .flatMap(({ environmentId, threadId, video, conversation }) => {
      const latest = video.versions[0];
      if (!latest) return [];
      const host = labels.get(environmentId) ?? environmentId;
      if (
        needle &&
        ![latest.title, video.title, conversation, latest.template, host].some((value) =>
          value?.toLocaleLowerCase().includes(needle),
        )
      )
        return [];
      const link: VideoLink = {
        id: JSON.stringify([environmentId, threadId, video.id]),
        title: latest.title,
        template: latest.template ?? "",
      };
      const selected = link.id === current?.id;
      const exact = latest.title.trim().toLocaleLowerCase() === published;
      const detail = [environments.length > 1 && host, conversation, link.template]
        .filter(Boolean)
        .join(" · ");
      return [{ link, selected, detail, rank: selected ? 2 : Number(exact) }];
    })
    .sort((a, b) => b.rank - a.rank);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("Link video")}</DialogTitle>
          <DialogDescription>
            <span className="line-clamp-2 wrap-anywhere">{title}</span>
          </DialogDescription>
          {current && (
            <p className="truncate text-xs text-mewq-accent">
              {gt("Linked video: {title}", { title: current.title })}
            </p>
          )}
          <Input
            type="search"
            aria-label={gt("Search videos")}
            placeholder={gt("Search videos, conversations, or templates")}
            value={query}
            onValueChange={setQuery}
          />
        </DialogHeader>
        <DialogPanel>
          <div className="grid min-w-0 gap-2 text-sm text-muted-foreground">
            {matches.map(({ link, detail, selected }) => (
              <button
                key={link.id}
                type="button"
                aria-pressed={selected}
                className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border p-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-mewq-accent aria-pressed:bg-mewq-accent/5"
                onClick={() => onLink(link)}
              >
                <FilmIcon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground wrap-anywhere">
                    {link.title}
                  </span>
                  <span className="block text-xs wrap-anywhere">{detail}</span>
                </span>
                {selected && <CheckIcon className="size-4 shrink-0 text-mewq-accent" />}
              </button>
            ))}
            {pending && (
              <p role="status">
                <T>Loading videos…</T>
              </p>
            )}
            {failed && (
              <p role="alert">
                <T>Some video libraries could not be loaded.</T>
              </p>
            )}
            {!matches.length && !failed && !pending && !incomplete && (
              <p role="status">
                <T>No videos match this view.</T>
              </p>
            )}
            {hasMore && (
              <Button variant="outline" onClick={load}>
                <T>Load more</T>
              </Button>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          {current && (
            <Button variant="ghost" onClick={() => onLink(null)}>
              <UnlinkIcon />
              {gt("Unlink video")}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {gt("Cancel")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
