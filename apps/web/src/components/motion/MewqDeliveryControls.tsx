import {
  MOTION_COVER_PROMPT_LIMIT,
  MOTION_COVER_RATIOS,
  defaultMotionDeliveryPreferences,
  type MotionDeliveryPreferences,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useId } from "react";

import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";

export function MewqDeliveryControls({
  value = defaultMotionDeliveryPreferences,
  onChange,
}: {
  value?: MotionDeliveryPreferences | undefined;
  onChange: (value: MotionDeliveryPreferences) => void;
}) {
  const gt = useGT();
  const coverId = useId();
  const copyId = useId();
  const ratioId = useId();
  const followVideo = gt("Follow video");
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-border/80 pt-2.5">
      <legend className="pr-2 text-xs font-medium">
        <T>Publishing extras</T>
      </legend>
      <div className="grid gap-x-4 gap-y-2 @[420px]:grid-cols-2">
        <label className="flex min-h-7 cursor-pointer items-center gap-2 text-xs" htmlFor={coverId}>
          <Switch
            id={coverId}
            size="sm"
            checked={value.cover}
            onCheckedChange={(cover) => onChange({ ...value, cover })}
          />
          <T>Generate cover</T>
        </label>
        <label className="flex min-h-7 cursor-pointer items-center gap-2 text-xs" htmlFor={copyId}>
          <Switch
            id={copyId}
            size="sm"
            checked={value.copy}
            onCheckedChange={(copy) => onChange({ ...value, copy })}
          />
          <T>Generate title, summary, and publishing copy</T>
        </label>
      </div>
      {value.cover ? (
        <div className="grid min-w-0 gap-2 @[420px]:grid-cols-[7rem_minmax(0,1fr)]">
          <div className="grid content-start gap-1">
            <span id={ratioId} className="text-xs font-medium">
              <T>Cover ratio</T>
            </span>
            <Select
              value={value.coverRatio ?? "video"}
              onValueChange={(choice) => {
                const coverRatio = MOTION_COVER_RATIOS.find((ratio) => choice === ratio);
                const { coverRatio: _previous, ...rest } = value;
                onChange({ ...rest, ...(coverRatio && { coverRatio }) });
              }}
            >
              <SelectTrigger aria-labelledby={ratioId} size="compact">
                <SelectValue>{value.coverRatio ?? followVideo}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="video">{followVideo}</SelectItem>
                {MOTION_COVER_RATIOS.map((ratio) => (
                  <SelectItem key={ratio} value={ratio}>
                    {ratio}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <label className="grid gap-1 text-xs font-medium">
            <span>
              <T>Cover instructions</T>
            </span>
            <Textarea
              rows={2}
              size="sm"
              maxLength={MOTION_COVER_PROMPT_LIMIT}
              placeholder={gt("Optional")}
              value={value.coverPrompt ?? ""}
              onChange={({ currentTarget }) =>
                onChange({ ...value, coverPrompt: currentTarget.value })
              }
            />
          </label>
          <p className="text-xs text-muted-foreground @[420px]:col-span-2">
            <T>Uses a video frame when no cover image is available.</T>
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}
