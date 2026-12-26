import { MotionPersonalTemplateVideoPath } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { Layers3Icon } from "lucide-react";
import { useState } from "react";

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
import { Textarea } from "../ui/textarea";

const isVideoPath = Schema.is(MotionPersonalTemplateVideoPath);

export function MewqExtractTemplateDialog({
  videoPath,
  onAddInstruction,
  disabled = false,
}: {
  readonly videoPath?: string;
  readonly onAddInstruction: (instruction: string) => void;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            size="compact"
            variant="outline"
            disabled={disabled || (videoPath !== undefined && !isVideoPath(videoPath))}
          />
        }
      >
        <Layers3Icon />
        <T>Extract template from video</T>
      </DialogTrigger>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Extract template from video</T>
          </DialogTitle>
          <DialogDescription>
            {videoPath ? (
              <T>
                The selected model will study this video and save a reusable template on this host
                after two different subjects render successfully.
              </T>
            ) : (
              <T>
                Attach an MP4, MOV, or WebM in the composer. The selected model will study it and
                save a reusable template on this host.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Textarea
            rows={3}
            aria-label={gt("What should the template capture?")}
            placeholder={gt("What should the template capture?")}
            value={notes}
            maxLength={1000}
            onChange={(event) => setNotes(event.currentTarget.value)}
          />
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="motion"
            onClick={() => {
              if (videoPath !== undefined && !isVideoPath(videoPath)) return;
              const source = videoPath
                ? `Call mewq_motion_inspect_template_source with videoPath ${JSON.stringify(videoPath)}.`
                : "Use the exact attachmentId for the video attached to this message with mewq_motion_inspect_template_source. Ask me to attach the video if it is missing.";
              const parts = [
                "Extract a private reusable MewQ Motion template from this reference video.",
                source,
                "Inspect the contact sheet. For each reusable style rule name the depicted feature and cite its 1-based sample index from reference.sampleTimes. Use the available layouts and animation presets. Keep person, event and other subject-specific content editable. Supply a different complete subject in alternate.values, with a matching alternate.subjectField, so the same template can render both. Declare materials and licenses. Call mewq_motion_save_personal_template with the returned requestId and report the saved version after both renders are verified.",
                ...(notes.trim() ? [`My direction: ${notes.trim()}`] : []),
              ];
              onAddInstruction(parts.join("\n\n"));
              setOpen(false);
              setNotes("");
            }}
          >
            <T>Continue with Agent</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
