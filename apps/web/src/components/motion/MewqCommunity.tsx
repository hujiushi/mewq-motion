import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import {
  MOTION_TEMPLATES,
  MOTION_TEMPLATE_TEXT_MAX,
  type MotionTemplateId,
} from "@t3tools/shared/motionTemplates";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  DownloadIcon,
  FolderIcon,
  KeyRoundIcon,
  LockIcon,
  RectangleHorizontalIcon,
  RectangleVerticalIcon,
  SquarePenIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useState, useRef } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { useComposerDraftStore } from "../../composerDraftStore";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useProjects, useQuietThreadShell } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { getMainAppThreadTarget } from "../sidebar/mainAppLocation";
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
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { MewqTemplatePromptEditor } from "./MewqTemplatePromptEditor";
import { MewqExtractTemplateDialog } from "./MewqExtractTemplateDialog";
import { MewqPersonalTemplateLibrary } from "./MewqPersonalTemplateLibrary";
import { MewqCreationSteps } from "./MewqCreationSteps";
import { MewqTemplateSample } from "./MewqTemplateSample";
import { motionTemplateCopy, motionTemplateFieldCopy } from "./motionTemplateCopy";
import {
  readLocalMotionTemplateOverrides,
  saveLocalMotionTemplateOverrides,
} from "./motionTemplatePreferences";
import { useMotionStyleKits } from "./useMotionStyleKits";

function readTemplateList(key: string): MotionTemplateId[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("mewq:templates:" + key) ?? "[]");
    if (Array.isArray(stored))
      return [
        ...new Set(
          stored.filter((value): value is MotionTemplateId =>
            MOTION_TEMPLATES.some((item) => item.id === value),
          ),
        ),
      ];
  } catch {
    return [];
  }
  return [];
}
function saveTemplateList(key: string, items: MotionTemplateId[]) {
  try {
    localStorage.setItem("mewq:templates:" + key, JSON.stringify(items));
  } catch {
    // In private windows the selection remains available for this session.
  }
}

export function MewqCommunity({ section }: { readonly section: "templates" | "skills" | "start" }) {
  const gt = useGT();
  const m = useMessages();
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const startCreation = useNewThreadHandler();
  const source = getMainAppThreadTarget();
  const sourceThread = useQuietThreadShell(source?.kind === "server" ? source.threadRef : null);
  const sourceDraft = useComposerDraftStore((store) =>
    source?.kind === "draft" ? store.getDraftSession(source.draftId) : null,
  );
  const sourceProject = sourceThread ?? sourceDraft;
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [tab, setTab] = useState<"recommended" | "personal" | "favorites" | "recent">(
    "recommended",
  );
  const [templateId, setTemplateId] = useState<MotionTemplateId | null>(null);
  const [favorites, setFavorites] = useState(() => readTemplateList("favorites"));
  const [recent, setRecent] = useState(() => readTemplateList("recent"));
  const [subjects, setSubjects] = useState<Record<string, string>>({});
  const [ratios, setRatios] = useState<Record<string, "16:9" | "9:16" | undefined>>({});
  const [dualRatios, setDualRatios] = useState<Record<string, boolean>>({});
  const [kitStatus, setKitStatus] = useState<{
    readonly tone: "ok" | "error";
    readonly text: string;
  } | null>(null);
  const [licenseDialogOpen, setLicenseDialogOpen] = useState(false);
  const [licenseInput, setLicenseInput] = useState("");
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const kitFileInput = useRef<HTMLInputElement>(null);
  const inspector = useRef<HTMLElement>(null);
  const visible =
    tab === "favorites"
      ? MOTION_TEMPLATES.filter((item) => favorites.includes(item.id))
      : tab === "recent"
        ? recent.flatMap((id) => MOTION_TEMPLATES.filter((item) => item.id === id))
        : MOTION_TEMPLATES;
  const current = visible.find((item) => item.id === templateId) ?? visible[0];
  const [localPrompts, setLocalPrompts] = useState(() =>
    Object.fromEntries(
      MOTION_TEMPLATES.map(({ id }) => [id, readLocalMotionTemplateOverrides(id)]),
    ),
  );
  const ratio = current
    ? (ratios[current.id] ?? localPrompts[current.id]?.ratio ?? "16:9")
    : "16:9";
  const activeProjects = projects.filter(
    (project) => project.archivedAt == null && !project.isScratch,
  );
  const choices = activeProjects.map((project) => {
    const ref = scopeProjectRef(project.environmentId, project.id);
    return { ref, value: scopedProjectKey(ref), label: project.title };
  });
  const sourceProjectKey = sourceProject
    ? scopedProjectKey(scopeProjectRef(sourceProject.environmentId, sourceProject.projectId))
    : null;
  const selected =
    choices.find((choice) => choice.value === (projectKey ?? sourceProjectKey)) ??
    choices[0] ??
    null;
  const carryFrom =
    source && sourceProject?.environmentId === selected?.ref.environmentId
      ? { carryFrom: source }
      : {};
  const starting = section === "start";
  const fromSkills = section === "skills";
  const title = starting ? gt("Choose a video template") : gt("Template center");
  const styleKitEnvId = selected?.ref.environmentId ?? primaryEnvironmentId;
  const {
    kits: installedKits,
    entitlement,
    importPackage,
    deletePackage,
    exportPackage,
    activateLicense,
  } = useMotionStyleKits(styleKitEnvId, true);
  const importedStyleKits = installedKits.filter((kit) => kit.source === "imported");
  const startTemplateTask = (prompt: string) => {
    if (selected) void startCreation(selected.ref, { freshDraft: true, prompt, ...carryFrom });
  };

  async function handleExportKit(kitId: string, version?: number) {
    setKitStatus(null);
    const exported = await exportPackage(kitId, version);
    if (!exported) {
      setKitStatus({ tone: "error", text: gt("Could not export the .mewqkit package.") });
      return;
    }
    const blob = new Blob([exported.packageJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exported.fileName;
    link.click();
    URL.revokeObjectURL(url);
    setKitStatus({
      tone: "ok",
      text: gt("Exported {fileName}", { fileName: exported.fileName }),
    });
  }

  async function handleImportKitFile(file: File) {
    setKitStatus(null);
    try {
      const text = await file.text();
      const outcome = await importPackage(text);
      if (outcome.ok) {
        setKitStatus({
          tone: "ok",
          text: gt("Imported Style Kit package {name}", { name: file.name }),
        });
      } else {
        setKitStatus({ tone: "error", text: outcome.message });
      }
    } catch {
      setKitStatus({ tone: "error", text: gt("Could not read the .mewqkit file.") });
    }
  }

  async function handleLicenseSubmit(clear = false) {
    setLicenseBusy(true);
    setLicenseError(null);
    const outcome = await activateLicense(clear ? null : licenseInput.trim());
    setLicenseBusy(false);
    if (outcome.ok) {
      setLicenseInput("");
      setLicenseDialogOpen(false);
      setKitStatus({
        tone: "ok",
        text: clear ? gt("License cleared (Free tier).") : gt("Style Kit license activated."),
      });
    } else {
      setLicenseError(outcome.message);
    }
  }

  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <span className="text-sm font-medium">{title}</span>
      </WorkspacePageHeader>
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto border-t border-border">
        <div className="mx-auto max-w-screen-2xl space-y-5 px-5 py-6 sm:px-8">
          {starting ? <MewqCreationSteps current={1} /> : null}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              {starting ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  <T>Watch a sample and pick a style for your first video.</T>
                </p>
              ) : fromSkills ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  <T>Workflow skills are now built into style templates.</T>
                </p>
              ) : null}
            </div>
            {selected ? (
              <div className="w-56 shrink-0">
                <Select
                  value={selected.value}
                  onValueChange={(value) => setProjectKey(value)}
                  items={choices}
                >
                  <SelectTrigger aria-label={gt("Select a project")}>
                    <FolderIcon />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {choices.map((choice) => (
                      <SelectItem key={choice.value} value={choice.value}>
                        {choice.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : (
              <Button variant="outline" onClick={() => openCommandPalette({ open: "add-project" })}>
                <FolderIcon />
                <T>Open local folder</T>
              </Button>
            )}
          </div>
          {starting && !selected ? (
            <p role="status" className="text-sm text-muted-foreground">
              <T>Open a folder to store your video project. You can try the sample now.</T>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["recommended", gt("Recommended")],
                  ["personal", gt("My templates")],
                  ["favorites", gt("Favorites")],
                  ["recent", gt("Recently used")],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  size="compact"
                  variant={tab === key ? "motion" : "ghost"}
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            {starting ? (
              <div className="flex flex-wrap items-center gap-2">
                <MewqTemplateSample
                  environmentId={null}
                  title={gt("Sample video · Zhou Yu at Red Cliffs")}
                  demo
                />
                <Button
                  size="sm"
                  variant="ghost-muted"
                  disabled={!selected}
                  onClick={() => {
                    if (selected)
                      void startCreation(selected.ref, { freshDraft: true, ...carryFrom });
                  }}
                >
                  <SquarePenIcon />
                  <T>Start from scratch</T>
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={kitFileInput}
                  hidden
                  type="file"
                  accept=".mewqkit,.json"
                  aria-label={gt("Import .mewqkit package")}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void handleImportKitFile(file);
                  }}
                />
                <Button
                  size="compact"
                  variant="outline"
                  onClick={() => kitFileInput.current?.click()}
                >
                  <UploadIcon />
                  <T>Import .mewqkit</T>
                </Button>
                <Dialog open={licenseDialogOpen} onOpenChange={setLicenseDialogOpen}>
                  <DialogTrigger render={<Button size="compact" variant="outline" />}>
                    <KeyRoundIcon />
                    {entitlement.tier === "free"
                      ? gt("Activate Pro / Pack")
                      : gt("Tier: {tier}", { tier: entitlement.tier.toUpperCase() })}
                  </DialogTrigger>
                  <DialogPopup>
                    <DialogHeader>
                      <DialogTitle>
                        <T>Style Kit license</T>
                      </DialogTitle>
                      <DialogDescription>
                        {gt("Current tier: {tier}", { tier: entitlement.tier.toUpperCase() })}
                      </DialogDescription>
                    </DialogHeader>
                    <DialogPanel>
                      <div className="space-y-3">
                        <Input
                          value={licenseInput}
                          placeholder={gt("License key")}
                          aria-label={gt("License key")}
                          onChange={(event) => setLicenseInput(event.currentTarget.value)}
                        />
                        {licenseError ? (
                          <p role="alert" className="text-xs text-destructive">
                            {licenseError}
                          </p>
                        ) : null}
                      </div>
                    </DialogPanel>
                    <DialogFooter>
                      {entitlement.tier !== "free" && entitlement.source === "license-file" ? (
                        <Button
                          variant="outline"
                          disabled={licenseBusy}
                          onClick={() => void handleLicenseSubmit(true)}
                        >
                          <T>Clear license</T>
                        </Button>
                      ) : null}
                      <Button
                        variant="motion"
                        disabled={licenseBusy || !licenseInput.trim()}
                        onClick={() => void handleLicenseSubmit(false)}
                      >
                        <T>Activate</T>
                      </Button>
                    </DialogFooter>
                  </DialogPopup>
                </Dialog>
                <MewqExtractTemplateDialog
                  disabled={!selected}
                  onAddInstruction={startTemplateTask}
                />
              </div>
            )}
          </div>
          {kitStatus ? (
            <p
              role={kitStatus.tone === "error" ? "alert" : "status"}
              className={`text-xs ${kitStatus.tone === "error" ? "text-destructive" : "text-mewq-accent"}`}
            >
              {kitStatus.text}
            </p>
          ) : null}
          {tab === "personal" ? (
            <MewqPersonalTemplateLibrary
              environmentId={selected?.ref.environmentId ?? primaryEnvironmentId}
              {...(selected && {
                ...(!starting && { onOptimize: startTemplateTask }),
                onUse: (version) => {
                  void startCreation(selected.ref, {
                    freshDraft: true,
                    ...carryFrom,
                    mewqMotion: {
                      firstVideo: true,
                      personalTemplate: { ref: version.ref, name: version.name },
                    },
                  });
                },
              })}
            />
          ) : (
            <div className="@container">
              <div className="grid items-start gap-5 @3xl:grid-cols-[minmax(0,1.6fr)_minmax(17rem,1fr)]">
                <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                  {visible.map((item) => {
                    const { id } = item;
                    const favorite = favorites.includes(id);
                    return (
                      <article
                        key={id}
                        className={`relative min-w-0 overflow-hidden rounded-xl border-2 bg-mewq-monitor ${current?.id === id ? "border-mewq-accent" : "border-transparent hover:border-mewq-accent/60"}`}
                      >
                        <button
                          type="button"
                          aria-pressed={current?.id === id}
                          className="relative flex aspect-[1.6] min-h-40 w-full flex-col justify-end gap-1 px-3 py-3 text-left text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mewq-accent"
                          onClick={() => {
                            setTemplateId(id);
                            if (
                              inspector.current &&
                              inspector.current.getBoundingClientRect().top >
                                window.innerHeight - 120
                            )
                              inspector.current.scrollIntoView({ block: "start" });
                          }}
                        >
                          <img
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 size-full object-cover"
                            src={`${import.meta.env.BASE_URL}mewq-samples/${id}.webp`}
                          />
                          <span className="absolute inset-0 bg-linear-to-t from-black/95 via-black/35 to-transparent" />
                          <span className="relative w-fit rounded-full bg-mewq-accent px-2 py-0.5 text-2xs font-medium text-mewq-accent-foreground">
                            <T>Style Kit · Consistent output</T>
                          </span>
                          <span className="relative text-base font-semibold leading-tight">
                            {m(motionTemplateCopy[id].name)}
                          </span>
                          <span className="relative text-xs text-white/85">
                            {m(motionTemplateFieldCopy[item.subject])} ·{" "}
                            {item.production
                              ? gt("Original soundtrack")
                              : gt("About {seconds} seconds", { seconds: item.defaultSeconds })}
                          </span>
                        </button>
                        <div className="absolute top-2 right-2">
                          <Button
                            size="icon-sm"
                            variant={favorite ? "motion" : "overlay"}
                            aria-label={gt("Favorite {name}", {
                              name: m(motionTemplateCopy[id].name),
                            })}
                            aria-pressed={favorite}
                            onClick={() => {
                              const next = favorite
                                ? favorites.filter((value) => value !== id)
                                : [...favorites, id];
                              setFavorites(next);
                              saveTemplateList("favorites", next);
                            }}
                          >
                            <StarIcon fill={favorite ? "currentColor" : "none"} />
                          </Button>
                        </div>
                        {!starting ? (
                          <div className="absolute top-2 left-2">
                            <MewqTemplatePromptEditor
                              compact
                              template={item}
                              value={localPrompts[id] ?? {}}
                              onSave={(options) => {
                                if (!saveLocalMotionTemplateOverrides(id, options)) return false;
                                setLocalPrompts((prompts) => ({ ...prompts, [id]: options }));
                                setRatios((previous) => ({ ...previous, [id]: options.ratio }));
                                return true;
                              }}
                            />
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
                {current ? (
                  <article
                    ref={inspector}
                    className="grid min-w-0 gap-4 rounded-xl border border-(--mewq-divider) bg-mewq-inspector p-4 @3xl:sticky @3xl:top-3"
                  >
                    <MewqTemplateSample
                      key={current.id}
                      inline
                      environmentId={null}
                      title={m(motionTemplateCopy[current.id].sample)}
                      template={current.id}
                    />
                    <div className="grid gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold">
                          {m(motionTemplateCopy[current.id].name)}
                        </h2>
                        <span className="rounded-full bg-mewq-accent/15 px-2.5 py-0.5 text-xs font-medium text-mewq-accent">
                          <T>Style Kit · Consistent output</T>
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {m(motionTemplateCopy[current.id].guide)}
                      </p>
                      {current.production ? (
                        <p className="text-xs font-medium text-mewq-accent">
                          {gt("Choose your soundtrack in the next step.")}
                        </p>
                      ) : null}
                    </div>
                    <label className="grid gap-2 text-sm font-medium">
                      {m(motionTemplateFieldCopy[current.subject])}
                      <Input
                        maxLength={MOTION_TEMPLATE_TEXT_MAX}
                        value={subjects[current.id] ?? ""}
                        placeholder={m(motionTemplateCopy[current.id].example)}
                        onValueChange={(value) =>
                          setSubjects((previous) => ({ ...previous, [current.id]: value }))
                        }
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(["9:16", "16:9"] as const).map((value) => (
                        <Button
                          key={value}
                          className="flex-1"
                          variant={ratio === value ? "motion" : "outline"}
                          aria-pressed={ratio === value}
                          onClick={() =>
                            setRatios((previous) => ({ ...previous, [current.id]: value }))
                          }
                        >
                          {value === "9:16" ? (
                            <RectangleVerticalIcon />
                          ) : (
                            <RectangleHorizontalIcon />
                          )}
                          {value === "9:16" ? gt("Portrait") : gt("Landscape")}
                        </Button>
                      ))}
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        className="accent-mewq-accent"
                        checked={dualRatios[current.id] === true}
                        onChange={({ currentTarget }) =>
                          setDualRatios((previous) => ({
                            ...previous,
                            [current.id]: currentTarget.checked,
                          }))
                        }
                      />
                      <T>Dual ratio (16:9 + 9:16 from one script)</T>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="lg"
                        variant="motion"
                        className="flex-1"
                        disabled={!selected}
                        onClick={() => {
                          if (!selected) return;
                          const id = current.id;
                          const next = [id, ...recent.filter((value) => value !== id)];
                          setRecent(next);
                          saveTemplateList("recent", next);
                          const options = localPrompts[id];
                          const templatePrompt = options?.templatePrompt;
                          const subject = subjects[id]?.trim();
                          void startCreation(selected.ref, {
                            freshDraft: true,
                            ...carryFrom,
                            mewqMotion: {
                              template: id,
                              firstVideo: true,
                              ...(templatePrompt && { templatePrompt }),
                              ...(options?.templateSkill && {
                                templateSkill: options.templateSkill,
                              }),
                              fields: {
                                ratio,
                                ...(dualRatios[id] ? { dualRatio: true } : {}),
                                ...(subject && { [current.subject]: subject }),
                              },
                            },
                          });
                        }}
                      >
                        <T>Use template</T>
                        <ArrowUpRightIcon />
                      </Button>
                      {!starting ? (
                        <Button
                          size="lg"
                          variant="outline"
                          title={gt("Export .mewqkit package")}
                          aria-label={gt("Export .mewqkit package")}
                          onClick={() => void handleExportKit(current.styleKitId)}
                        >
                          <DownloadIcon />
                        </Button>
                      ) : null}
                    </div>
                  </article>
                ) : (
                  <p
                    role="status"
                    className="col-span-full py-8 text-center text-sm text-muted-foreground"
                  >
                    {tab === "favorites"
                      ? gt("Star a template to find it here.")
                      : gt("Templates you use will appear here.")}
                  </p>
                )}
              </div>
              {importedStyleKits.length > 0 ? (
                <section className="mt-6 space-y-3 border-t border-border pt-5">
                  <h2 className="text-base font-semibold">
                    <T>Imported Style Kits (.mewqkit)</T>
                  </h2>
                  <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
                    {importedStyleKits.map((kit) => (
                      <article
                        key={`${kit.id}@${kit.version}`}
                        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold wrap-anywhere">{kit.name}</h3>
                          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium uppercase">
                            {kit.tier}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          {kit.description}
                        </p>
                        <p className="text-2xs text-muted-foreground">
                          {kit.id} · v{kit.version} · {kit.ratios.join(" / ")}
                        </p>
                        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                          {kit.entitled ? (
                            <Button
                              size="compact"
                              variant="motion"
                              disabled={!selected}
                              onClick={() =>
                                startTemplateTask(
                                  `Use the installed Style Kit "${kit.id}" v${kit.version}. First call mewq_motion_inspect_style_kit with kitId="${kit.id}" and version=${kit.version}, then author a MotionEpisodeSpec and render with mewq_motion_render_episode.`,
                                )
                              }
                            >
                              <T>Use Style Kit</T>
                              <ArrowUpRightIcon />
                            </Button>
                          ) : (
                            <Button
                              size="compact"
                              variant="outline"
                              onClick={() => setLicenseDialogOpen(true)}
                            >
                              <LockIcon />
                              {gt("Unlock {tier}", { tier: kit.tier.toUpperCase() })}
                            </Button>
                          )}
                          <Button
                            size="icon-sm"
                            variant="outline"
                            aria-label={gt("Export .mewqkit package")}
                            onClick={() => void handleExportKit(kit.id, kit.version)}
                          >
                            <DownloadIcon />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost-muted"
                            aria-label={gt("Remove imported Style Kit")}
                            onClick={() => void deletePackage(kit.id, kit.version)}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
