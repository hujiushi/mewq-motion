import { isProviderSkillUserInvocable } from "@t3tools/client-runtime/providerSkills";
import {
  MOTION_PERSONAL_TEMPLATE_FIELD_MAX,
  type EnvironmentId,
  type MotionPersonalTemplateVersion,
  type ServerProviderSkill,
} from "@t3tools/contracts";
import {
  MOTION_TEMPLATES,
  MOTION_TEMPLATE_MAX_SECONDS,
  MOTION_TEMPLATE_MIN_SECONDS,
  MOTION_TEMPLATE_TEXT_MAX,
  getMotionTemplateBrief,
  type MewqMotionDraftOptions,
  type MotionTemplateId,
} from "@t3tools/shared/motionTemplates";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { T, useGT, useMessages } from "gt-react";
import {
  BookOpenIcon,
  ChevronDownIcon,
  Layers3Icon,
  Music2Icon,
  PlayIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { collectComposerPromptInlineTokens } from "../../composer-editor-mentions";
import { MewqBeatInspector } from "../motion/MewqBeatInspector";
import { MewqCreationSetup } from "../motion/MewqCreationSetup";
import { MewqDeliveryControls } from "../motion/MewqDeliveryControls";
import { MewqTemplatePromptEditor } from "../motion/MewqTemplatePromptEditor";
import { motionTemplateCopy, motionTemplateFieldCopy } from "../motion/motionTemplateCopy";
import { readLocalMotionTemplateOverrides } from "../motion/motionTemplatePreferences";
import {
  latestMotionPersonalTemplates,
  useMotionPersonalTemplates,
} from "../motion/useMotionPersonalTemplates";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuCheckboxItem, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { cn } from "../../lib/utils";

export const MEWQ_MUSIC_EXTENSIONS: ReadonlyArray<string> = [
  ".aac",
  ".flac",
  ".m4a",
  ".mp3",
  ".ogg",
  ".opus",
  ".wav",
];

export function MewqComposerOptions({
  environmentId,
  draft,
  skills,
  prompt,
  onOptions,
  onToggleSkill,
  files,
  onChooseMusic,
  onClearMusic,
  onMusicDuration,
  setupHost,
  modelSlot,
  modelLabel,
  onChooseModel,
  onStartBlank,
  recipe,
  providerIssue,
  onRepairProvider,
  onGenerate,
  generateDisabled,
  advanced,
  onToggleAdvanced,
}: {
  readonly environmentId: EnvironmentId;
  readonly draft: MewqMotionDraftOptions | null | undefined;
  readonly skills: ReadonlyArray<ServerProviderSkill>;
  readonly prompt: string;
  readonly onOptions: (selection: MewqMotionDraftOptions | null) => void;
  readonly onToggleSkill: (skillName: string) => void;
  readonly files: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly file: File | null;
  }>;
  readonly onChooseMusic: (file: File) => string | null;
  readonly onClearMusic: () => void;
  readonly onMusicDuration: (id: string, seconds: number) => void;
  readonly modelSlot?: React.ReactNode;
  readonly setupHost: HTMLElement | null;
  readonly modelLabel?: string | undefined;
  readonly onChooseModel: () => void;
  readonly onStartBlank: () => void;
  readonly recipe?: React.ReactNode;
  readonly providerIssue?: string | undefined;
  readonly onRepairProvider?: (() => void) | undefined;
  readonly onGenerate?: (() => void) | undefined;
  readonly generateDisabled?: boolean | undefined;
  readonly advanced?: boolean | undefined;
  readonly onToggleAdvanced?: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const template = MOTION_TEMPLATES.find(({ id }) => id === draft?.template);
  const personal = draft?.personalTemplate;
  const [menuOpen, setMenuOpen] = useState(false);
  const { versions, pending } = useMotionPersonalTemplates(
    environmentId,
    menuOpen || personal !== undefined,
  );
  const personalVersion = personal
    ? versions.find(({ ref }) => ref.id === personal.ref.id && ref.version === personal.ref.version)
    : undefined;
  const personalChoices = latestMotionPersonalTemplates(versions);
  const templateLabel = gt("Select animation template");
  const skillLabel = gt("Select provider skills");
  const selectedSkills = new Set(
    collectComposerPromptInlineTokens(prompt).flatMap((token) =>
      token.type === "skill" ? [token.value] : [],
    ),
  );
  const availableSkills = skills.filter(isProviderSkillUserInvocable);
  const selectTemplate = (id: MotionTemplateId | null) => {
    if (id === (draft?.template ?? null) && !personal) return;
    const { ratio: defaultRatio, ...overrides } = id ? readLocalMotionTemplateOverrides(id) : {};
    const ratio = defaultRatio ?? draft?.fields?.ratio;
    const next: MewqMotionDraftOptions = {
      ...(id
        ? {
            template: id,
            ...(draft?.firstVideo && { firstVideo: true as const }),
            ...(draft?.delivery && { delivery: draft.delivery }),
            ...overrides,
            ...(draft?.fields || ratio
              ? {
                  fields: {
                    ...(draft?.fields?.duration === undefined
                      ? {}
                      : { duration: draft.fields.duration }),
                    ...(ratio === undefined ? {} : { ratio }),
                  },
                }
              : {}),
          }
        : {}),
      ...(draft?.workflow ? { workflow: draft.workflow } : {}),
    };
    onOptions(next.template || next.workflow ? next : null);
  };
  const selectPersonal = (version: MotionPersonalTemplateVersion) => {
    if (version.ref.id === personal?.ref.id && version.ref.version === personal.ref.version) return;
    onOptions({
      personalTemplate: { ref: version.ref, name: version.name },
      ...(draft?.firstVideo && { firstVideo: true as const }),
      ...(draft?.workflow && { workflow: draft.workflow }),
      ...(draft?.delivery && { delivery: draft.delivery }),
    });
  };

  const details =
    template && draft ? (
      <MotionTemplateFields
        key={template.id}
        template={template}
        draft={draft}
        files={files}
        onOptions={onOptions}
        onChooseMusic={onChooseMusic}
        onClearMusic={onClearMusic}
        onMusicDuration={onMusicDuration}
        modelSlot={modelSlot}
        roomy={setupHost !== null}
        onGenerate={onGenerate}
        generateDisabled={generateDisabled}
        advanced={advanced}
      />
    ) : personal && draft ? (
      <section
        aria-label={gt("Template details")}
        className={cn(
          "space-y-3 rounded-lg border border-border/80 bg-muted/35 p-3",
          setupHost === null && "max-h-[min(45dvh,24rem)] overflow-y-auto",
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2">
          <h3 className="text-sm font-semibold">{personal.name}</h3>
          <span className="text-xs text-muted-foreground">
            {gt("Version {version}", { version: personal.ref.version })}
          </span>
        </header>
        {personalVersion ? (
          <div className="grid gap-x-3 gap-y-2 @[410px]:grid-cols-2">
            {personalVersion.fields.map(({ id, label, example }) => (
              <label key={id} className="grid gap-1 text-xs font-medium">
                {label}
                <Input
                  size="compact"
                  value={personal.values?.[id] ?? ""}
                  placeholder={example}
                  maxLength={MOTION_PERSONAL_TEMPLATE_FIELD_MAX}
                  onChange={(event) =>
                    onOptions({
                      ...draft,
                      personalTemplate: {
                        ...personal,
                        values: { ...personal.values, [id]: event.currentTarget.value },
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground" role="status">
            {pending
              ? gt("Loading personal templates…")
              : gt("The selected template version is unavailable on this host.")}
          </p>
        )}
        <MewqDeliveryControls
          value={draft.delivery}
          onChange={(delivery) => onOptions({ ...draft, delivery })}
        />
        {onGenerate ? (
          <div
            data-motion-generate=""
            className="flex min-w-0 flex-wrap items-stretch justify-end gap-2 border-t border-border pt-3"
          >
            {modelSlot}
            <Button
              variant="motion"
              disabled={generateDisabled || !personalVersion}
              onClick={onGenerate}
            >
              <PlayIcon />
              <T>Generate video</T>
            </Button>
          </div>
        ) : null}
      </section>
    ) : null;
  return (
    <div className="space-y-2 pb-2" aria-label={gt("Animation options")}>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuTrigger
            render={
              <Button
                className="min-w-0 shrink"
                size="compact"
                variant={template || personal ? "motion" : "outline"}
                aria-label={templateLabel}
              />
            }
          >
            <Layers3Icon />
            <span className="truncate">
              {template
                ? m(motionTemplateCopy[template.id].name)
                : (personal?.name ?? templateLabel)}
            </span>
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuPopup side="top" align="start" className="max-h-80 overflow-y-auto">
            {MOTION_TEMPLATES.map(({ id }) => (
              <MenuCheckboxItem
                key={id}
                aria-label={m(motionTemplateCopy[id].name)}
                checked={template?.id === id}
                closeOnClick
                onCheckedChange={(checked) => selectTemplate(checked ? id : null)}
              >
                <span className="min-w-0 space-y-0.5">
                  <span className="block">{m(motionTemplateCopy[id].name)}</span>
                  <span className="block max-w-64 whitespace-normal text-xs text-muted-foreground">
                    {m(motionTemplateCopy[id].description)}
                  </span>
                </span>
              </MenuCheckboxItem>
            ))}
            {personalChoices.map((version) => (
              <MenuCheckboxItem
                key={version.ref.id}
                checked={
                  personal?.ref.id === version.ref.id &&
                  personal.ref.version === version.ref.version
                }
                closeOnClick
                onCheckedChange={(checked) =>
                  checked ? selectPersonal(version) : selectTemplate(null)
                }
              >
                <span className="min-w-0 space-y-0.5">
                  <span className="block">{version.name}</span>
                  <span className="block max-w-64 whitespace-normal text-xs text-muted-foreground">
                    {gt("Personal template · Version {version}", { version: version.ref.version })}
                  </span>
                </span>
              </MenuCheckboxItem>
            ))}
            <MenuItem onClick={() => selectTemplate(null)}>
              <T>No template</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
        {template || personal ? (
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt("Remove animation template")}
            onClick={() => selectTemplate(null)}
          >
            <XIcon />
          </Button>
        ) : null}
        <Menu>
          <MenuTrigger
            render={
              <Button
                className="min-w-0 shrink"
                size="compact"
                variant="outline"
                aria-label={skillLabel}
              />
            }
          >
            <BookOpenIcon />
            <span className="truncate">{skillLabel}</span>
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuPopup side="top" align="start" className="max-h-72 overflow-y-auto">
            {availableSkills.length > 0 ? (
              availableSkills.map((skill) => (
                <MenuCheckboxItem
                  key={skill.name}
                  checked={selectedSkills.has(skill.name)}
                  closeOnClick={false}
                  onCheckedChange={() => onToggleSkill(skill.name)}
                >
                  {formatProviderSkillDisplayName(skill)}
                </MenuCheckboxItem>
              ))
            ) : (
              <MenuItem disabled>
                <T>No skills available for this provider</T>
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
        {draft?.workflow ? (
          <Button
            size="compact"
            variant="ghost-muted"
            aria-label={gt("Remove storyboard drafting workflow")}
            onClick={() => {
              const { workflow: _workflow, ...rest } = draft;
              onOptions(rest.template || rest.personalTemplate ? rest : null);
            }}
          >
            <T>Storyboard drafting</T>
            <XIcon />
          </Button>
        ) : null}
      </div>
      {setupHost
        ? createPortal(
            <MewqCreationSetup
              recipe={recipe}
              environmentId={environmentId}
              templateName={template ? m(motionTemplateCopy[template.id].name) : personal?.name}
              template={template?.id}
              personalTemplate={personalVersion?.ref}
              modelLabel={modelLabel}
              onChooseModel={onChooseModel}
              onChooseTemplate={() => setMenuOpen(true)}
              onStartBlank={onStartBlank}
              providerIssue={providerIssue}
              onRepairProvider={onRepairProvider}
              firstVideo={draft?.firstVideo}
              advanced={advanced}
              onToggleAdvanced={onToggleAdvanced}
            >
              {details}
            </MewqCreationSetup>,
            setupHost,
          )
        : (details ?? recipe)}
      {!setupHost && draft?.firstVideo && advanced && onToggleAdvanced ? (
        <Button size="sm" variant="ghost-muted" onClick={onToggleAdvanced}>
          <T>Back to guided view</T>
        </Button>
      ) : null}
    </div>
  );
}

function MotionTemplateFields({
  template,
  draft,
  files,
  onOptions,
  onChooseMusic,
  onClearMusic,
  onMusicDuration,
  roomy,
  modelSlot,
  onGenerate,
  generateDisabled,
  advanced,
}: Pick<
  Parameters<typeof MewqComposerOptions>[0],
  | "files"
  | "onOptions"
  | "onChooseMusic"
  | "onClearMusic"
  | "onMusicDuration"
  | "modelSlot"
  | "onGenerate"
  | "generateDisabled"
  | "advanced"
> & {
  readonly template: (typeof MOTION_TEMPLATES)[number];
  readonly draft: MewqMotionDraftOptions;
  readonly roomy: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const prefix = useId();
  const filePicker = useRef<HTMLInputElement>(null);
  const subjectField = useRef<HTMLInputElement>(null);
  const musicButton = useRef<HTMLButtonElement>(null);
  const advancedSettings = useRef<HTMLDetailsElement>(null);
  const durationInput = useRef<HTMLInputElement>(null);
  const soundtrackPreview = useRef<HTMLAudioElement>(null);
  const [subjectTouched, setSubjectTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [unreadableMusic, setUnreadableMusic] = useState<string | null>(null);
  const brief = getMotionTemplateBrief(draft, files);
  const errors = brief.status === "invalid" ? brief.errors : null;
  const field = (
    key: "heroName" | "eventName" | "topic" | "place" | "focus" | "duration" | "accent",
    value: string,
  ) => {
    onOptions({ ...draft, fields: { ...draft.fields, [key]: value } });
  };
  const selectedMusic = files.find(({ id }) => id === draft.musicAttachmentId);
  const file = selectedMusic?.file;
  const musicId = selectedMusic?.id;
  const musicSeconds = draft.musicDurationSeconds;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Own the preview URL and read the soundtrack duration from its local file.
  useEffect(() => {
    const audio = soundtrackPreview.current;
    if (!file || !musicId || !audio) return;
    const url = URL.createObjectURL(file);
    const fail = () => setUnreadableMusic(musicId);
    const timer = window.setTimeout(fail, 8000);
    audio.onerror = fail;
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      if (Number.isFinite(audio.duration) && audio.duration > 0)
        onMusicDuration(musicId, audio.duration);
      else fail();
    };
    audio.src = url;
    return () => {
      window.clearTimeout(timer);
      audio.onerror = null;
      audio.onloadedmetadata = null;
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    };
  }, [file, musicId, onMusicDuration]);
  const subjectError = (subjectTouched || attempted) && errors?.[template.subject];
  const durationError = errors?.duration;
  const matchMusic = template.production !== undefined || draft.durationMode === "music";
  const copy = motionTemplateCopy[template.id];
  const accent = draft.fields?.accent ?? template.accent;
  const musicRequired =
    attempted && errors?.musicDuration === "required"
      ? gt("Choose a soundtrack to continue.")
      : null;
  const delivery = (
    <MewqDeliveryControls
      value={draft.delivery}
      onChange={(delivery) => onOptions({ ...draft, delivery })}
    />
  );
  function generate() {
    setAttempted(true);
    if (errors?.[template.subject]) subjectField.current?.focus();
    else if (errors?.music || errors?.musicDuration) musicButton.current?.focus();
    else if (durationError && !matchMusic) {
      if (advancedSettings.current) advancedSettings.current.open = true;
      durationInput.current?.focus();
    } else if (durationError && matchMusic) musicButton.current?.focus();
    else onGenerate?.();
  }
  return (
    <section
      aria-label={gt("Template details")}
      className={cn(
        "@container space-y-3 rounded-lg border border-border/80 bg-muted/35 p-3",
        !roomy && "max-h-[min(45dvh,24rem)] overflow-y-auto",
      )}
    >
      <header className="space-y-1 border-b border-border/80 pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{m(copy.name)}</h3>
          {!draft.firstVideo || advanced ? (
            <MewqTemplatePromptEditor
              template={template}
              value={{
                ...(draft.templatePrompt !== undefined && { templatePrompt: draft.templatePrompt }),
                ...(draft.templateSkill !== undefined && { templateSkill: draft.templateSkill }),
              }}
              draft={draft}
              files={files}
              onSave={({ ratio: _ratio, ...options }) => {
                const { templatePrompt: _prompt, templateSkill: _skill, ...rest } = draft;
                onOptions({ ...rest, ...options });
              }}
            />
          ) : null}
        </div>
        <p className="line-clamp-2 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
          {draft.firstVideo && !advanced
            ? m(copy.guide)
            : (draft.templatePrompt ?? m(copy.description))}
        </p>
        {draft.templatePrompt || draft.firstVideo ? null : (
          <p className="text-xs leading-relaxed text-foreground/85">{m(copy.outline)}</p>
        )}
      </header>
      <div className="grid items-start gap-x-3 gap-y-2.5 @[410px]:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-xs font-medium">
          <span id={`${prefix}-subject-label`}>
            {m(motionTemplateFieldCopy[template.subject])}{" "}
            <span className="text-destructive" aria-hidden>
              *
            </span>
          </span>
          <Input
            ref={subjectField}
            size="compact"
            aria-labelledby={`${prefix}-subject-label`}
            value={draft.fields?.[template.subject] ?? ""}
            placeholder={draft.firstVideo ? m(copy.example) : undefined}
            aria-required="true"
            aria-invalid={Boolean(subjectError)}
            aria-describedby={subjectError ? `${prefix}-subject` : undefined}
            maxLength={MOTION_TEMPLATE_TEXT_MAX}
            onBlur={() => setSubjectTouched(true)}
            onChange={(event) => field(template.subject, event.currentTarget.value)}
          />
          {subjectError ? (
            <span id={`${prefix}-subject`} className="text-destructive">
              <T>Fill in this required field.</T>
            </span>
          ) : null}
        </label>
        <label className="col-span-full grid min-w-0 gap-1 text-xs font-medium">
          <span className="flex justify-between gap-2">
            <span>{m(motionTemplateFieldCopy.focus)}</span>
            <span aria-hidden className="font-mono text-muted-foreground">
              {draft.fields?.focus?.length ?? 0}/{MOTION_TEMPLATE_TEXT_MAX}
            </span>
          </span>
          <Textarea
            size="sm"
            rows={1}
            className="[&>textarea]:max-h-[6lh] [&>textarea]:resize-none"
            placeholder={gt("Optional")}
            value={draft.fields?.focus ?? ""}
            maxLength={MOTION_TEMPLATE_TEXT_MAX}
            onChange={(event) => field("focus", event.currentTarget.value)}
          />
        </label>
        <div className="col-span-full flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          <span className="font-medium">
            {template.production ? <T>Original soundtrack (required)</T> : <T>Background music</T>}
          </span>
          <input
            ref={filePicker}
            hidden
            type="file"
            aria-label={gt("Background music file")}
            accept={MEWQ_MUSIC_EXTENSIONS.join(",")}
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (selected) setMusicError(onChooseMusic(selected));
            }}
          />
          <Button
            ref={musicButton}
            size="compact"
            variant="outline"
            aria-describedby={musicRequired ? `${prefix}-music-error` : undefined}
            onClick={() => filePicker.current?.click()}
          >
            <Music2Icon />
            {draft.musicAttachmentId ? <T>Replace music file</T> : <T>Choose music file</T>}
          </Button>
          {draft.musicAttachmentId ? (
            <>
              {selectedMusic ? (
                <span className="max-w-full truncate text-muted-foreground">
                  {selectedMusic.name}
                </span>
              ) : null}
              {template.production && selectedMusic ? (
                <output aria-live="polite" className="whitespace-nowrap text-muted-foreground">
                  {musicSeconds !== undefined
                    ? gt("{seconds} seconds", { seconds: Math.round(musicSeconds * 100) / 100 })
                    : !file || unreadableMusic === musicId
                      ? gt("Choose an audio file with a readable duration.")
                      : gt("Reading music duration…")}
                </output>
              ) : null}
              <Button
                size="icon-micro"
                variant="ghost-muted"
                aria-label={
                  template.production ? gt("Remove original soundtrack") : gt("Use automatic music")
                }
                onClick={() => {
                  setMusicError(null);
                  onClearMusic();
                }}
              >
                <XIcon />
              </Button>
            </>
          ) : (
            <span className="text-muted-foreground">
              {template.production && draft.firstVideo ? (
                <T>The video matches your soundtrack and cuts to its beats.</T>
              ) : template.production ? (
                <T>The soundtrack sets the length. Agent uses its measured beats to plan scenes.</T>
              ) : (
                <T>Leave blank and Agent will generate background music.</T>
              )}
            </span>
          )}
          {musicError || errors?.music ? (
            <span role="alert" className="w-full text-destructive">
              {musicError ?? gt("The selected music file is unavailable. Choose it again.")}
            </span>
          ) : null}
          {musicRequired ? (
            <span id={`${prefix}-music-error`} role="alert" className="w-full text-destructive">
              {musicRequired}
            </span>
          ) : null}
          {template.production && durationError ? (
            <span role="alert" className="w-full text-destructive">
              {gt("Use a soundtrack between {min} and {max} seconds.", {
                min: MOTION_TEMPLATE_MIN_SECONDS,
                max: MOTION_TEMPLATE_MAX_SECONDS,
              })}
            </span>
          ) : null}
          {file ? (
            <audio
              ref={soundtrackPreview}
              aria-label={gt("Preview soundtrack")}
              controls
              preload="metadata"
              className="h-9 w-full"
            />
          ) : null}
        </div>
      </div>
      <details ref={advancedSettings} className="border-t border-border/80 pt-2">
        <summary className="cursor-pointer text-xs font-medium">
          <T>Advanced video settings</T>
        </summary>
        <div className="mt-2.5 grid items-start gap-x-3 gap-y-2.5 @[410px]:grid-cols-2">
          <div className="grid min-w-0 gap-1 text-xs font-medium">
            <span id={`${prefix}-accent-label`}>{m(motionTemplateFieldCopy.accent)}</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-labelledby={`${prefix}-accent-label`}
                aria-describedby={`${prefix}-accent-help`}
                className="h-8 w-10 cursor-pointer rounded-md border border-input bg-background p-1"
                value={accent}
                onChange={(event) => field("accent", event.currentTarget.value)}
              />
              <span className="font-mono text-xs text-muted-foreground">{accent}</span>
              {draft.fields?.accent && draft.fields.accent !== template.accent ? (
                <Button
                  size="micro"
                  variant="ghost-muted"
                  onClick={() => field("accent", template.accent)}
                >
                  <T>Restore template color</T>
                </Button>
              ) : null}
            </div>
            <span id={`${prefix}-accent-help`} className="font-normal text-muted-foreground">
              <T>Colors accents such as labels, highlighted words, and light effects.</T>
            </span>
          </div>
          {!template.production ? (
            <div className="grid min-w-0 gap-1 text-xs font-medium">
              <label htmlFor={matchMusic ? undefined : `${prefix}-duration-input`}>
                {m(motionTemplateFieldCopy.duration)}
              </label>
              {matchMusic ? (
                <output
                  className="flex min-h-8 items-center text-muted-foreground"
                  aria-live="polite"
                >
                  {!selectedMusic
                    ? gt("Choose a music file to match its duration.")
                    : musicSeconds !== undefined
                      ? gt("{seconds} seconds", { seconds: Math.round(musicSeconds * 100) / 100 })
                      : !file || unreadableMusic === musicId
                        ? gt(
                            "Choose music with a readable duration or enter the video length manually.",
                          )
                        : gt("Reading music duration…")}
                </output>
              ) : (
                <Input
                  ref={durationInput}
                  id={`${prefix}-duration-input`}
                  size="compact"
                  inputMode="decimal"
                  aria-invalid={Boolean(durationError)}
                  aria-describedby={durationError ? `${prefix}-duration` : undefined}
                  placeholder={String(template.defaultSeconds)}
                  value={draft.fields?.duration ?? ""}
                  maxLength={20}
                  onChange={(event) => field("duration", event.currentTarget.value)}
                />
              )}
              <label className="flex min-h-6 cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  className="accent-mewq-accent"
                  checked={matchMusic}
                  onChange={({ currentTarget }) =>
                    onOptions({
                      ...draft,
                      durationMode: currentTarget.checked ? "music" : "manual",
                    })
                  }
                />
                <T>Match music duration</T>
              </label>
              {durationError ? (
                <span id={`${prefix}-duration`} className="text-destructive">
                  {gt("Enter a duration between {min} and {max} seconds.", {
                    min: MOTION_TEMPLATE_MIN_SECONDS,
                    max: MOTION_TEMPLATE_MAX_SECONDS,
                  })}
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="grid min-w-0 gap-1 text-xs font-medium">
            <span id={`${prefix}-ratio`}>{m(motionTemplateFieldCopy.ratio)}</span>
            <Select
              value={draft.fields?.ratio ?? "16:9"}
              onValueChange={(ratio) => {
                if (ratio === "16:9" || ratio === "9:16")
                  onOptions({ ...draft, fields: { ...draft.fields, ratio } });
              }}
            >
              <SelectTrigger size="compact" aria-labelledby={`${prefix}-ratio`}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="16:9">16:9</SelectItem>
                <SelectItem value="9:16">9:16</SelectItem>
              </SelectPopup>
            </Select>
            <label className="flex min-h-6 cursor-pointer items-center gap-1.5 font-normal">
              <input
                type="checkbox"
                className="accent-mewq-accent"
                checked={draft.fields?.dualRatio === true}
                onChange={({ currentTarget }) =>
                  onOptions({
                    ...draft,
                    fields: {
                      ...draft.fields,
                      ...(currentTarget.checked ? { dualRatio: true } : { dualRatio: false }),
                    },
                  })
                }
              />
              <T>Render both 16:9 &amp; 9:16 (dual ratio)</T>
            </label>
          </div>
        </div>
        {template.production && file && musicId && musicSeconds !== undefined ? (
          <MewqBeatInspector key={musicId} file={file} duration={musicSeconds} />
        ) : null}
        {draft.firstVideo ? <div className="mt-3">{delivery}</div> : null}
      </details>
      {!draft.firstVideo ? delivery : null}
      {onGenerate ? (
        <div
          data-motion-generate=""
          className="flex min-w-0 flex-wrap items-stretch justify-end gap-2 border-t border-border pt-3"
        >
          {modelSlot}
          <Button variant="motion" disabled={generateDisabled} onClick={generate}>
            <PlayIcon />
            <T>Generate video</T>
          </Button>
        </div>
      ) : null}
    </section>
  );
}
