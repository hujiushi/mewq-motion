import type { EnvironmentId, MotionPersonalTemplateRef } from "@t3tools/contracts";
import { HISTORICAL_BEAT_TEMPLATE, type MotionTemplateId } from "@t3tools/shared/motionTemplates";
import { T } from "gt-react";
import { ClapperboardIcon, DownloadIcon, PlayIcon } from "lucide-react";
import { useRef, useState } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";

export function MewqTemplateSample({
  environmentId,
  title,
  template = HISTORICAL_BEAT_TEMPLATE,
  personal,
  demo = false,
  inline = false,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly title: string;
  readonly template?: MotionTemplateId | undefined;
  readonly personal?: MotionPersonalTemplateRef | undefined;
  readonly demo?: boolean;
  readonly inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);
  const cover = useAssetUrlState(
    environmentId,
    personal ? { _tag: "motion-template-media", template: personal, media: "cover" } : null,
  );
  const sample = useAssetUrlState(
    environmentId,
    open && personal
      ? { _tag: "motion-template-media", template: personal, media: "sample" }
      : null,
  );
  const base = `${import.meta.env.BASE_URL}mewq-samples/${template}`;
  const poster = personal ? (cover._tag === "Success" ? cover.url : null) : `${base}.webp`;
  const video = personal ? (sample._tag === "Success" ? sample.url : null) : `${base}.mp4`;
  const trigger = (
    <DialogTrigger render={<Button size="sm" variant={demo ? "outline" : "overlay"} />}>
      <PlayIcon />
      {demo ? <T>Try the sample</T> : <T>Watch sample</T>}
    </DialogTrigger>
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) preview.current?.pause();
        setOpen(next);
      }}
    >
      {demo ? (
        trigger
      ) : inline && poster && video ? (
        <figure className="relative min-w-0 overflow-hidden rounded-lg bg-mewq-monitor">
          <video
            ref={preview}
            aria-label={title}
            className="aspect-video w-full object-contain"
            controls
            playsInline
            preload="none"
            poster={poster}
            src={video}
          />
          <div className="absolute top-2 right-2">{trigger}</div>
        </figure>
      ) : (
        <figure className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          <div className="relative grid aspect-video place-items-center overflow-hidden bg-mewq-monitor">
            {poster ? (
              <img
                src={poster}
                alt=""
                loading="lazy"
                className="absolute inset-0 size-full object-cover"
              />
            ) : (
              <ClapperboardIcon
                aria-hidden
                className="absolute bottom-3 left-3 size-5 text-muted-foreground"
              />
            )}
            {trigger}
          </div>
          <figcaption className="px-3 py-2 text-xs font-medium">{title}</figcaption>
        </figure>
      )}
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {demo ? (
            <DialogDescription>
              <T>Play a finished example and save it to your device. No AI connection is needed.</T>
            </DialogDescription>
          ) : null}
        </DialogHeader>
        <DialogPanel>
          {open ? (
            <MediaVideoPlayer
              src={video}
              label={title}
              sourceFailed={Boolean(personal && sample._tag === "Failure")}
              showPlayButton
              className="block w-full"
              videoClassName="max-h-[50dvh]"
            />
          ) : null}
        </DialogPanel>
        {demo && video ? (
          <DialogFooter>
            <Button
              variant="motion"
              render={<a href={video} download={`${template}-sample.mp4`} />}
            >
              <DownloadIcon />
              <T>Save sample MP4</T>
            </Button>
          </DialogFooter>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
