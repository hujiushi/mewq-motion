import {
  MOTION_FPS,
  type EnvironmentId,
  type MotionPersonalTemplateVersion,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, ClapperboardIcon, PlayIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";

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
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import {
  latestMotionPersonalTemplates,
  useMotionPersonalTemplates,
} from "./useMotionPersonalTemplates";
import { motionClock } from "./motionTimeline";

export function MewqPersonalTemplateLibrary({
  environmentId,
  onUse,
  onOptimize,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly onUse?: (version: MotionPersonalTemplateVersion) => void;
  readonly onOptimize?: (prompt: string) => void;
}) {
  const gt = useGT();
  const { versions, error, pending, refresh, setDefault } =
    useMotionPersonalTemplates(environmentId);
  const latest = latestMotionPersonalTemplates(versions);
  return (
    <section aria-label={gt("My templates")} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          <T>My templates</T>
        </h2>
        <Button
          size="compact"
          variant="outline"
          onClick={refresh}
          disabled={!environmentId || pending}
        >
          <RefreshCwIcon />
          <T>Refresh templates</T>
        </Button>
      </div>
      {pending ? (
        <p role="status" className="text-sm text-muted-foreground">
          <T>Loading personal templates…</T>
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {!pending && !error && latest.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-7 text-sm text-muted-foreground">
          <T>Personal templates appear here after you extract one from a video.</T>
        </div>
      ) : null}
      {environmentId && latest.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {latest.map((version) => (
            <PersonalTemplateCard
              key={version.ref.id}
              environmentId={environmentId}
              latest={version}
              versions={versions
                .filter(({ ref }) => ref.id === version.ref.id)
                .sort((a, b) => b.ref.version - a.ref.version)}
              onUse={onUse}
              onOptimize={onOptimize}
              onRestore={setDefault}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function PersonalTemplateCard({
  environmentId,
  latest,
  versions,
  onUse,
  onOptimize,
  onRestore,
}: {
  readonly environmentId: EnvironmentId;
  readonly latest: MotionPersonalTemplateVersion;
  readonly versions: readonly MotionPersonalTemplateVersion[];
  readonly onUse: ((version: MotionPersonalTemplateVersion) => void) | undefined;
  readonly onOptimize: ((prompt: string) => void) | undefined;
  readonly onRestore: (ref: MotionPersonalTemplateVersion["ref"]) => Promise<boolean>;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState<number | null>(null);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [view, setView] = useState<"sample" | "alternate" | "reference">("sample");
  const [restoreError, setRestoreError] = useState(false);
  const version = versions.find(({ ref }) => ref.version === selected) ?? latest;
  const validation = version.validation;
  const activeView = validation ? view : "sample";
  const cover = useAssetUrlState(environmentId, {
    _tag: "motion-template-media",
    template: version.ref,
    media: "cover",
  });
  const sample = useAssetUrlState(
    environmentId,
    sampleOpen ? { _tag: "motion-template-media", template: version.ref, media: activeView } : null,
  );
  const viewLabels = {
    sample: gt("Original subject sample"),
    alternate: gt("Alternate subject sample"),
    reference: gt("Style evidence"),
  };
  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
      <Dialog
        open={sampleOpen}
        onOpenChange={(open) => {
          setSampleOpen(open);
          if (!open) setView("sample");
        }}
      >
        <div className="relative flex h-32 items-center justify-center overflow-hidden border-b border-border bg-mewq-monitor">
          {cover._tag === "Success" ? (
            <img
              className="absolute inset-0 size-full object-cover"
              src={cover.url}
              loading="lazy"
              alt=""
            />
          ) : (
            <ClapperboardIcon
              aria-hidden
              className="absolute left-4 bottom-4 size-8 text-muted-foreground"
            />
          )}
          <DialogTrigger render={<Button size="sm" variant="outline" />}>
            <PlayIcon />
            <T>Watch sample</T>
          </DialogTrigger>
        </div>
        <DialogPopup className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{version.name}</DialogTitle>
            <DialogDescription>
              {gt("Version {version}", { version: version.ref.version })}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {validation ? (
              <div
                role="group"
                aria-label={gt("Template validation")}
                className="flex flex-wrap gap-2"
              >
                {(["sample", "alternate", "reference"] as const).map((part) => (
                  <Button
                    key={part}
                    size="compact"
                    variant={activeView === part ? "motion" : "outline"}
                    aria-pressed={activeView === part}
                    onClick={() => setView(part)}
                  >
                    {viewLabels[part]}
                  </Button>
                ))}
              </div>
            ) : null}
            {sampleOpen && activeView === "alternate" && validation ? (
              <p className="text-sm text-muted-foreground">
                {gt("Alternate subject: {subject}", { subject: validation.alternateSubject })}
              </p>
            ) : null}
            {sampleOpen &&
              (sample._tag === "Success" ? (
                activeView === "reference" && validation ? (
                  <figure className="space-y-2">
                    <div className="relative">
                      <img
                        className="w-full rounded-md"
                        src={sample.url}
                        alt={gt("Reference video frames")}
                      />
                      <div
                        aria-hidden
                        className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-2"
                      >
                        {validation.reference.sampleTimes.map((time, index) => (
                          <span
                            key={time}
                            className="m-1 self-start justify-self-start rounded-xs bg-mewq-monitor/90 px-1.5 py-0.5 font-mono text-2xs text-white"
                          >
                            {index + 1}
                          </span>
                        ))}
                      </div>
                    </div>
                    <figcaption className="text-xs text-muted-foreground wrap-anywhere">
                      {validation.reference.source.label}
                    </figcaption>
                  </figure>
                ) : (
                  <MediaVideoPlayer
                    key={activeView}
                    src={sample.url}
                    label={validation ? viewLabels[activeView] : version.name}
                    showPlayButton
                    preload="metadata"
                    className="w-full overflow-hidden rounded-md bg-black"
                    videoClassName="max-h-[45dvh]"
                  />
                )
              ) : sample._tag === "Failure" ? (
                <p role="alert" className="text-sm text-destructive">
                  <T>The template sample is unavailable.</T>
                </p>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  <T>Loading…</T>
                </p>
              ))}
            {activeView === "reference" && validation ? (
              <ol className="space-y-2">
                {validation.evidence.map(({ sample, observation, rule }) => (
                  <li
                    key={JSON.stringify([sample, rule])}
                    className="space-y-1 rounded-lg border border-border p-3"
                  >
                    <p className="font-mono text-xs tabular-nums text-mewq-accent">
                      {gt("Sample {number} · {time}", {
                        number: sample,
                        time: motionClock(
                          (validation.reference.sampleTimes[sample - 1] ?? 0) * MOTION_FPS,
                        ),
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground wrap-anywhere">{observation}</p>
                    <p className="text-sm font-medium wrap-anywhere">{rule}</p>
                  </li>
                ))}
              </ol>
            ) : null}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
      <div className="flex flex-1 flex-col items-start gap-2 p-4">
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-base font-semibold wrap-anywhere">{version.name}</h3>
          <Select
            value={String(version.ref.version)}
            onValueChange={(next) => setSelected(next ? Number(next) : null)}
          >
            <SelectTrigger size="compact" aria-label={gt("Template version")}>
              <SelectValue>{gt("Version {version}", { version: version.ref.version })}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {versions.map(({ ref }) => (
                <SelectItem key={ref.version} value={String(ref.version)}>
                  {gt("Version {version}", { version: ref.version })}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground wrap-anywhere">
          {version.description}
        </p>
        <p className="flex gap-2 text-xs text-muted-foreground">
          <span>{version.ratio}</span>
          <span>{gt("HyperFrames {version}", { version: "0.9.97" })}</span>
          {validation ? (
            <span className="font-medium text-mewq-accent">
              <T>Alternate sample verified</T>
            </span>
          ) : null}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button size="compact" disabled={!onUse} onClick={() => onUse?.(version)}>
            <T>Use template</T>
            <ArrowUpRightIcon />
          </Button>
          <OptimizeTemplateDialog version={version} onOptimize={onOptimize} />
          {!version.isDefault ? (
            <Button
              size="compact"
              variant="outline"
              onClick={() => void onRestore(version.ref).then((saved) => setRestoreError(!saved))}
            >
              <T>Use version as default</T>
            </Button>
          ) : null}
          {restoreError ? (
            <p role="alert" className="text-xs text-destructive">
              <T>Could not restore the template version.</T>
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function OptimizeTemplateDialog({
  version,
  onOptimize,
}: {
  readonly version: MotionPersonalTemplateVersion;
  readonly onOptimize: ((prompt: string) => void) | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="compact" variant="outline" disabled={!onOptimize} />}>
        <T>Optimize with Agent</T>
      </DialogTrigger>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Optimize personal template</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              The selected model applies your feedback. The new version is saved after both subjects
              render successfully.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Textarea
            rows={3}
            aria-label={gt("What should change?")}
            placeholder={gt("What should change?")}
            value={notes}
            maxLength={1000}
            onChange={(event) => setNotes(event.currentTarget.value)}
          />
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="motion"
            disabled={!notes.trim()}
            onClick={() => {
              if (!onOptimize || !notes.trim()) return;
              onOptimize(
                [
                  `Optimize my personal MewQ Motion template ${JSON.stringify(version.name)} from revision ${version.ref.version}.`,
                  `First call mewq_motion_inspect_personal_template with ${JSON.stringify(version.ref)}. Review its reference frames and keep accurate evidence observations and stable field and scene IDs. In the revised candidate include a meaningful alternate subject and field values so both topics can render. Call mewq_motion_save_personal_template with the returned requestId. Report a saved version after both renders are verified.`,
                  `My feedback: ${notes.trim()}`,
                ].join("\n\n"),
              );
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
