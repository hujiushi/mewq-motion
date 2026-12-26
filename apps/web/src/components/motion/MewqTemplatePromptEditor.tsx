import { buildMewqMotionWorkflowInstructions } from "@t3tools/shared/composerContextReferences";
import {
  getMotionTemplateBrief,
  MOTION_TEMPLATE_PROMPT_MAX,
  MOTION_TEMPLATE_SKILL_MAX,
  type MewqMotionDraftOptions,
  type MotionTemplate,
} from "@t3tools/shared/motionTemplates";
import { T, useMessages, useGT } from "gt-react";
import { PencilLineIcon } from "lucide-react";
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
import { motionTemplateCopy } from "./motionTemplateCopy";
import type { MotionTemplateOverrides } from "./motionTemplatePreferences";

export function MewqTemplatePromptEditor({
  template,
  value,
  onSave,
  draft,
  files = [],
  compact = false,
}: {
  readonly compact?: boolean;
  readonly template: MotionTemplate;
  readonly value: MotionTemplateOverrides;
  readonly onSave: (options: MotionTemplateOverrides) => boolean | void;
  readonly draft?: MewqMotionDraftOptions;
  readonly files?: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}) {
  const m = useMessages();
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [skill, setSkill] = useState("");
  const [ratio, setRatio] = useState<"16:9" | "9:16">("16:9");
  const [preview, setPreview] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const prompt = text.trim();
  const override = prompt !== template.recipe ? prompt : undefined;
  const skillOverride =
    template.production && skill.trim() !== template.production.skill ? skill.trim() : undefined;
  const candidate = draft && {
    ...draft,
    templatePrompt: prompt,
    ...(template.production && { templateSkill: skill }),
  };
  const canPreview = candidate && getMotionTemplateBrief(candidate, files).status === "ready";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setText(value.templatePrompt ?? template.recipe);
          setSkill(value.templateSkill ?? template.production?.skill ?? "");
          setRatio(value.ratio ?? "16:9");
          setPreview(false);
          setSaveFailed(false);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={
          compact ? (
            <Button
              size="icon-sm"
              variant="overlay"
              aria-label={template.production ? gt("Edit template") : gt("Edit template prompt")}
            />
          ) : (
            <Button size="compact" variant="outline" />
          )
        }
      >
        <PencilLineIcon />
        {compact ? null : template.production ? <T>Edit template</T> : <T>Edit template prompt</T>}
      </DialogTrigger>
      <DialogPopup className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{m(motionTemplateCopy[template.id].name)}</DialogTitle>
          <DialogDescription>
            {template.production ? (
              <T>
                Choose the creative instructions, bound Skill, and defaults for the engraving
                template.
              </T>
            ) : draft ? (
              <T>Change the instructions for this draft, then send it with your selected model.</T>
            ) : (
              <T>
                Save your own prompt as the default for new uses of this template on this device.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-3">
            <label className="grid gap-1.5 text-sm font-medium">
              <span className="flex justify-between gap-2">
                <T>Template prompt</T>
                <span aria-hidden className="font-mono text-xs text-muted-foreground">
                  {text.length}/{MOTION_TEMPLATE_PROMPT_MAX}
                </span>
              </span>
              <Textarea
                rows={6}
                maxLength={MOTION_TEMPLATE_PROMPT_MAX}
                value={text}
                onChange={(event) => setText(event.currentTarget.value)}
              />
            </label>
            {template.production ? (
              <>
                <details className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
                  <summary className="cursor-pointer font-medium">
                    <T>Bound Skill · Version 1</T>
                  </summary>
                  <label className="mt-2 grid gap-1.5">
                    <span className="font-medium">
                      <T>Skill instructions</T>
                    </span>
                    <Textarea
                      rows={7}
                      maxLength={MOTION_TEMPLATE_SKILL_MAX}
                      value={skill}
                      onChange={(event) => setSkill(event.currentTarget.value)}
                    />
                  </label>
                </details>
                {!draft ? (
                  <label className="grid gap-1.5 text-xs font-medium">
                    <span>
                      <T>Default aspect ratio</T>
                    </span>
                    <select
                      className="h-8 w-36 rounded-md border border-input bg-background px-2"
                      value={ratio}
                      onChange={(event) =>
                        setRatio(event.currentTarget.value === "9:16" ? "9:16" : "16:9")
                      }
                    >
                      <option value="16:9">16:9</option>
                      <option value="9:16">9:16</option>
                    </select>
                  </label>
                ) : null}
              </>
            ) : null}
            {candidate ? (
              <details
                open={preview}
                onToggle={(event) => setPreview(event.currentTarget.open)}
                className="rounded-md border border-border bg-muted/30 p-2.5 text-xs"
              >
                <summary className="cursor-pointer font-medium">
                  <T>Preview Agent context</T>
                </summary>
                {preview && canPreview && prompt ? (
                  <pre className="mt-2 max-h-52 overflow-auto leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                    {buildMewqMotionWorkflowInstructions(candidate, files)}
                  </pre>
                ) : preview ? (
                  <p className="mt-2 text-muted-foreground">
                    <T>Complete the template fields and prompt to preview.</T>
                  </p>
                ) : null}
              </details>
            ) : null}
            {saveFailed ? (
              <p role="alert" className="text-xs text-destructive">
                <T>Could not save the template prompt on this device.</T>
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={
              text === template.recipe &&
              (!template.production ||
                (skill === template.production.skill && (draft !== undefined || ratio === "16:9")))
            }
            onClick={() => {
              setText(template.recipe);
              setSkill(template.production?.skill ?? "");
              setRatio("16:9");
            }}
          >
            {template.production ? (
              <T>Restore template defaults</T>
            ) : (
              <T>Restore built-in prompt</T>
            )}
          </Button>
          <Button
            variant="motion"
            disabled={
              !prompt ||
              prompt.length > MOTION_TEMPLATE_PROMPT_MAX ||
              (template.production !== undefined && !skill.trim())
            }
            onClick={() => {
              if (
                onSave({
                  ...(override !== undefined && { templatePrompt: override }),
                  ...(skillOverride !== undefined && { templateSkill: skillOverride }),
                  ...(template.production && !draft && ratio !== "16:9" && { ratio }),
                }) === false
              )
                setSaveFailed(true);
              else setOpen(false);
            }}
          >
            {draft ? (
              <T>Apply to this draft</T>
            ) : template.production ? (
              <T>Save template settings</T>
            ) : (
              <T>Save template prompt</T>
            )}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
