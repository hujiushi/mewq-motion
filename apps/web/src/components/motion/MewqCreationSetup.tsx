import type { EnvironmentId, MotionPersonalTemplateRef } from "@t3tools/contracts";
import type { MotionTemplateId } from "@t3tools/shared/motionTemplates";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, Layers3Icon, SlidersHorizontalIcon, SquarePenIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "../ui/button";
import { MewqCreationSteps } from "./MewqCreationSteps";
import { MewqTemplateSample } from "./MewqTemplateSample";
import { motionTemplateCopy } from "./motionTemplateCopy";

interface CreationSetupProps {
  readonly children: ReactNode;
  readonly recipe: ReactNode;
  readonly environmentId: EnvironmentId;
  readonly templateName: string | undefined;
  readonly template: MotionTemplateId | undefined;
  readonly personalTemplate: MotionPersonalTemplateRef | undefined;
  readonly modelLabel: string | undefined;
  readonly onChooseModel: () => void;
  readonly onChooseTemplate: () => void;
  readonly onStartBlank: () => void;
  readonly providerIssue: string | undefined;
  readonly onRepairProvider: (() => void) | undefined;
  readonly firstVideo?: boolean | undefined;
  readonly advanced?: boolean | undefined;
  readonly onToggleAdvanced?: (() => void) | undefined;
}

export function MewqCreationSetup({
  children,
  recipe,
  environmentId,
  templateName,
  template,
  personalTemplate,
  modelLabel,
  onChooseModel,
  onChooseTemplate,
  onStartBlank,
  providerIssue,
  onRepairProvider,
  firstVideo,
  advanced,
  onToggleAdvanced,
}: CreationSetupProps) {
  const gt = useGT();
  const m = useMessages();
  return (
    <section
      aria-label={gt("Video setup")}
      className="mx-auto w-full max-w-5xl space-y-4 px-4 py-5 xl:px-6"
    >
      {firstVideo ? <MewqCreationSteps current={2} /> : null}
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {firstVideo ? <T>Add your content</T> : <T>Video setup</T>}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {templateName ? (
              <T>
                Fill in the template and select Generate video to see your preview and scenes here.
              </T>
            ) : (
              <T>Choose a template or describe the video you want to make.</T>
            )}
          </p>
        </div>
        {modelLabel && !firstVideo ? (
          <Button size="compact" variant="outline" onClick={onChooseModel}>
            <span className="max-w-64 truncate">{modelLabel}</span>
          </Button>
        ) : null}
      </header>
      {providerIssue ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs"
          role="status"
        >
          <p className="min-w-0 flex-1 wrap-anywhere">{providerIssue}</p>
          {onRepairProvider ? (
            <Button size="compact" variant="outline" onClick={onRepairProvider}>
              {firstVideo ? <T>Connect your AI</T> : <T>Open provider settings</T>}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!templateName ? (
        <div className="flex flex-wrap gap-2">
          {recipe}
          <Button size="sm" variant="motion" onClick={onChooseTemplate}>
            <Layers3Icon />
            <T>Start from a template</T>
          </Button>
          <Button size="sm" variant="outline" onClick={onStartBlank}>
            <SquarePenIcon />
            <T>Start from scratch</T>
          </Button>
        </div>
      ) : null}
      <div className="@container">
        <div
          className={
            templateName && (template || personalTemplate)
              ? "grid items-start gap-4 @[38rem]:grid-cols-[minmax(18rem,1fr)_minmax(0,1.1fr)]"
              : "space-y-3"
          }
        >
          {children}
          {!templateName || template || personalTemplate ? (
            <MewqTemplateSample
              key={
                personalTemplate
                  ? `sample:${personalTemplate.id}:${personalTemplate.version}`
                  : `sample:${template ?? "default"}`
              }
              environmentId={environmentId}
              title={
                personalTemplate
                  ? (templateName ?? gt("Watch sample"))
                  : m(motionTemplateCopy[template ?? "historical-engraving-beat"].sample)
              }
              template={template}
              personal={personalTemplate}
            />
          ) : null}
        </div>
      </div>
      {firstVideo ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <Button
            size="sm"
            variant="ghost-muted"
            render={<Link to="/motion/$section" params={{ section: "start" }} />}
          >
            <ArrowLeftIcon />
            <T>Choose another template</T>
          </Button>
          {onToggleAdvanced ? (
            <Button size="sm" variant="ghost-muted" onClick={onToggleAdvanced}>
              <SlidersHorizontalIcon />
              {advanced ? <T>Back to guided view</T> : <T>Open advanced workspace</T>}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
