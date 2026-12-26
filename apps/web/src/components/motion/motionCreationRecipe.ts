import {
  IsoDateTime,
  ModelSelection,
  MotionDeliveryPreferences,
  MotionPersonalTemplateRef,
  type EnvironmentId,
  type ProjectId,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import {
  MOTION_TEMPLATES,
  MOTION_TEMPLATE_MAX_SECONDS,
  MOTION_TEMPLATE_MIN_SECONDS,
  MotionTemplateRenderSelection,
  type MewqMotionDraftOptions,
} from "@t3tools/shared/motionTemplates";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";
import { collectComposerPromptInlineTokens } from "../../composer-editor-mentions";

const {
  id: templateId,
  version: templateVersion,
  aspectRatio,
} = MotionTemplateRenderSelection.fields;
const { cover, copy, coverRatio } = MotionDeliveryPreferences.fields;
const durationPattern = /^\d+(?:\.\d+)?$/;
const accentPattern = /^#[0-9a-f]{6}$/i;
const storedRecipeSchema = Schema.Struct({
  version: Schema.Literal(1),
  submittedAt: IsoDateTime,
  template: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("built-in"), id: templateId, version: templateVersion }),
      Schema.Struct({ kind: Schema.Literal("personal"), ref: MotionPersonalTemplateRef }),
    ]),
  ),
  workflow: Schema.optionalKey(Schema.Literal("storyboard")),
  fields: Schema.optionalKey(
    Schema.Struct({
      ratio: Schema.optionalKey(aspectRatio),
      dualRatio: Schema.optionalKey(Schema.Boolean),
      accent: Schema.optionalKey(Schema.String.check(Schema.isPattern(accentPattern))),
      duration: Schema.optionalKey(
        Schema.String.check(Schema.isMaxLength(20), Schema.isPattern(durationPattern)),
      ),
    }),
  ),
  delivery: Schema.optionalKey(Schema.Struct({ cover, copy, coverRatio })),
  durationMode: Schema.optionalKey(Schema.Literals(["manual", "music"])),
  modelSelection: ModelSelection,
  skills: Schema.Array(Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9:_-]*$/i))),
});

type StoredMotionCreationRecipe = typeof storedRecipeSchema.Type;
export type MotionCreationRecipe = Omit<StoredMotionCreationRecipe, "version" | "submittedAt">;

const decodeStoredRecipe = Schema.decodeUnknownSync(storedRecipeSchema);
const recipeChangeEvent = "mewq:creation-recipe-changed";

function recipeKey({ environmentId, projectId }: ScopedProjectRef) {
  return `mewq:creation-recipe:${JSON.stringify([environmentId, projectId])}`;
}

function readRecipeItem(key: string, storage?: Pick<Storage, "getItem">) {
  try {
    return (storage ?? localStorage).getItem(key);
  } catch {
    return null;
  }
}

function decodeRecipeItem(item: string | null): StoredMotionCreationRecipe | null {
  if (item === null) return null;
  try {
    return decodeStoredRecipe(JSON.parse(item));
  } catch {
    return null;
  }
}

function readRecipe(item: string | null): MotionCreationRecipe | null {
  const stored = decodeRecipeItem(item);
  if (!stored) return null;
  const { version: _version, submittedAt: _submittedAt, ...recipe } = stored;
  return recipe;
}

export function readMotionCreationRecipe(
  scope: ScopedProjectRef,
  storage?: Pick<Storage, "getItem">,
): MotionCreationRecipe | null {
  return readRecipe(readRecipeItem(recipeKey(scope), storage));
}

function subscribeToRecipes(notify: () => void) {
  window.addEventListener(recipeChangeEvent, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(recipeChangeEvent, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useMotionCreationRecipe(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): MotionCreationRecipe | null {
  const key = projectId === null ? null : recipeKey({ environmentId, projectId });
  const item = useSyncExternalStore(
    subscribeToRecipes,
    () => (key === null ? null : readRecipeItem(key)),
    () => null,
  );
  return readRecipe(item);
}

function reusableDuration(duration: string | undefined): string | undefined {
  const seconds = Number(duration);
  if (
    duration === undefined ||
    duration.length > 20 ||
    !durationPattern.test(duration) ||
    seconds < MOTION_TEMPLATE_MIN_SECONDS ||
    seconds > MOTION_TEMPLATE_MAX_SECONDS
  ) {
    return undefined;
  }
  return duration;
}

export function rememberMotionCreationRecipe(
  scope: ScopedProjectRef,
  {
    submittedAt,
    draft,
    modelSelection,
    prompt,
    availableSkillNames,
  }: {
    readonly submittedAt: IsoDateTime;
    readonly draft: MewqMotionDraftOptions | null | undefined;
    readonly modelSelection: ModelSelection;
    readonly prompt: string;
    readonly availableSkillNames: ReadonlyArray<string>;
  },
  storage?: Pick<Storage, "getItem" | "setItem">,
) {
  const builtIn = MOTION_TEMPLATES.find(({ id }) => id === draft?.template);
  const personal = draft?.personalTemplate;
  const template: MotionCreationRecipe["template"] = personal
    ? { kind: "personal", ref: { id: personal.ref.id, version: personal.ref.version } }
    : builtIn
      ? { kind: "built-in", id: builtIn.id, version: builtIn.production?.version ?? 1 }
      : undefined;
  const durationMode = builtIn?.production ? "music" : draft?.durationMode;
  const duration = durationMode === "music" ? undefined : reusableDuration(draft?.fields?.duration);
  const { ratio, dualRatio, accent } = draft?.fields ?? {};
  const fields = {
    ...(ratio !== undefined && { ratio }),
    ...(dualRatio === true && { dualRatio: true }),
    ...(accent && accentPattern.test(accent) && { accent }),
    ...(duration !== undefined && { duration }),
  };
  const delivery = draft?.delivery;
  const skills = new Set(
    collectComposerPromptInlineTokens(prompt).flatMap((item) =>
      item.type === "skill" && availableSkillNames.includes(item.value) ? [item.value] : [],
    ),
  );
  const storedRecipe: StoredMotionCreationRecipe = {
    version: 1,
    submittedAt,
    ...(template && { template }),
    ...(draft?.workflow && { workflow: draft.workflow }),
    ...(Object.keys(fields).length > 0 && { fields }),
    ...(delivery && {
      delivery: {
        cover: delivery.cover,
        copy: delivery.copy,
        ...(delivery.coverRatio && { coverRatio: delivery.coverRatio }),
      },
    }),
    ...(durationMode && { durationMode }),
    modelSelection: {
      instanceId: modelSelection.instanceId,
      model: modelSelection.model,
      ...(modelSelection.options && {
        options: modelSelection.options.map(({ id, value }) => ({ id, value })),
      }),
    },
    skills: [...skills],
  };
  try {
    const target = storage ?? localStorage;
    const key = recipeKey(scope);
    const previous = decodeRecipeItem(target.getItem(key));
    if (previous && Date.parse(previous.submittedAt) > Date.parse(submittedAt)) return;
    target.setItem(key, JSON.stringify(storedRecipe));
  } catch {
    return;
  }
  if (!storage && typeof window !== "undefined") window.dispatchEvent(new Event(recipeChangeEvent));
}

type PersonalTemplate = NonNullable<MewqMotionDraftOptions["personalTemplate"]>;

function samePersonalTemplate(
  left: MotionPersonalTemplateRef,
  right: MotionPersonalTemplateRef | undefined,
) {
  return left.id === right?.id && left.version === right.version;
}

export function applyMotionCreationRecipe(
  current: MewqMotionDraftOptions | null | undefined,
  recipe: MotionCreationRecipe,
  resolvedPersonalTemplate?: Pick<PersonalTemplate, "ref" | "name">,
): MewqMotionDraftOptions | null {
  const { template, workflow, durationMode } = recipe;
  if (
    template?.kind === "personal" &&
    (!resolvedPersonalTemplate || !samePersonalTemplate(template.ref, resolvedPersonalTemplate.ref))
  ) {
    return null;
  }
  const sameTemplate =
    template?.kind === "personal"
      ? samePersonalTemplate(template.ref, current?.personalTemplate?.ref)
      : !current?.personalTemplate && template?.id === current?.template;
  const {
    template: _template,
    personalTemplate: _personalTemplate,
    workflow: _workflow,
    fields: currentFields = {},
    delivery: currentDelivery,
    durationMode: _durationMode,
    ...currentDraft
  } = (sameTemplate ? current : null) ?? {};
  const {
    ratio: _ratio,
    dualRatio: _dualRatio,
    accent: _accent,
    duration: _duration,
    ...storyFields
  } = currentFields;
  const fields = { ...storyFields, ...recipe.fields };
  const currentCoverPrompt = currentDelivery?.coverPrompt;
  const delivery = recipe.delivery
    ? {
        ...recipe.delivery,
        ...(currentCoverPrompt !== undefined && { coverPrompt: currentCoverPrompt }),
      }
    : currentCoverPrompt === undefined
      ? undefined
      : { cover: false, copy: false, coverPrompt: currentCoverPrompt };
  const personalTemplate =
    template?.kind === "personal" && resolvedPersonalTemplate
      ? {
          ref: resolvedPersonalTemplate.ref,
          name: resolvedPersonalTemplate.name,
          ...(sameTemplate &&
            current?.personalTemplate?.values && { values: current.personalTemplate.values }),
        }
      : undefined;
  const options = {
    ...currentDraft,
    ...(template?.kind === "built-in" && { template: template.id }),
    ...(personalTemplate && { personalTemplate }),
    ...(workflow && { workflow }),
    ...(Object.keys(fields).length > 0 && { fields }),
    ...(durationMode && { durationMode }),
    ...(delivery && { delivery }),
  };
  return Object.keys(options).length > 0 ? options : null;
}

const storedSeriesPresetSchema = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  episodeNumber: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9999 })),
  updatedAt: IsoDateTime,
  recipe: storedRecipeSchema,
});
const storedSeriesPresetListSchema = Schema.Array(storedSeriesPresetSchema).check(
  Schema.isMaxLength(24),
);
const decodeStoredSeriesList = Schema.decodeUnknownSync(storedSeriesPresetListSchema);

export interface MotionSeriesPreset {
  readonly id: string;
  readonly name: string;
  readonly episodeNumber: number;
  readonly updatedAt: IsoDateTime;
  readonly recipe: MotionCreationRecipe;
}

const seriesChangeEvent = "mewq:series-presets-changed";
const emptySeriesPresets: readonly MotionSeriesPreset[] = [];

function seriesKey({ environmentId, projectId }: ScopedProjectRef) {
  return `mewq:series-presets:${JSON.stringify([environmentId, projectId])}`;
}

function decodeSeriesList(raw: string | null): MotionSeriesPreset[] {
  if (!raw) return [];
  try {
    const parsed = decodeStoredSeriesList(JSON.parse(raw));
    return parsed.map((entry) => {
      const { version: _v, submittedAt: _s, ...recipe } = entry.recipe;
      return {
        id: entry.id,
        name: entry.name,
        episodeNumber: entry.episodeNumber,
        updatedAt: entry.updatedAt,
        recipe,
      };
    });
  } catch {
    return [];
  }
}

export function listMotionSeriesPresets(
  scope: ScopedProjectRef,
  storage?: Pick<Storage, "getItem">,
): MotionSeriesPreset[] {
  return decodeSeriesList(readRecipeItem(seriesKey(scope), storage));
}

function subscribeToSeries(notify: () => void) {
  window.addEventListener(seriesChangeEvent, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(seriesChangeEvent, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useMotionSeriesPresets(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): readonly MotionSeriesPreset[] {
  const key = projectId === null ? null : seriesKey({ environmentId, projectId });
  const raw = useSyncExternalStore(
    subscribeToSeries,
    () => (key === null ? null : readRecipeItem(key)),
    () => null,
  );
  return raw === null ? emptySeriesPresets : decodeSeriesList(raw);
}

function writeSeriesList(
  scope: ScopedProjectRef,
  list: readonly MotionSeriesPreset[],
  storage?: Pick<Storage, "setItem">,
) {
  const payload = list.slice(0, 24).map((item) => ({
    id: item.id,
    name: item.name,
    episodeNumber: item.episodeNumber,
    updatedAt: item.updatedAt,
    recipe: {
      version: 1 as const,
      submittedAt: item.updatedAt,
      ...item.recipe,
    },
  }));
  try {
    (storage ?? localStorage).setItem(seriesKey(scope), JSON.stringify(payload));
  } catch {
    return;
  }
  if (!storage && typeof window !== "undefined") window.dispatchEvent(new Event(seriesChangeEvent));
}

export function saveMotionSeriesPreset(
  scope: ScopedProjectRef,
  input: {
    readonly id?: string;
    readonly name: string;
    readonly recipe: MotionCreationRecipe;
    readonly episodeNumber?: number;
    readonly updatedAt?: IsoDateTime;
  },
  storage?: Pick<Storage, "getItem" | "setItem">,
): MotionSeriesPreset | null {
  const name = input.name.trim().slice(0, 80);
  if (!name) return null;
  const existing = listMotionSeriesPresets(scope, storage);
  const id = input.id?.trim() || `series-${Date.now().toString(36)}-${Math.floor(existing.length + 1)}`;
  const prev = existing.find((item) => item.id === id);
  const updatedAt = input.updatedAt ?? (new Date().toISOString() as IsoDateTime);
  const entry: MotionSeriesPreset = {
    id,
    name,
    episodeNumber: input.episodeNumber ?? prev?.episodeNumber ?? 1,
    updatedAt,
    recipe: input.recipe,
  };
  const next = [entry, ...existing.filter((item) => item.id !== id)];
  writeSeriesList(scope, next, storage);
  return entry;
}

export function deleteMotionSeriesPreset(
  scope: ScopedProjectRef,
  presetId: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): void {
  const existing = listMotionSeriesPresets(scope, storage);
  const next = existing.filter((item) => item.id !== presetId);
  writeSeriesList(scope, next, storage);
}

export function advanceSeriesPresetEpisode(
  scope: ScopedProjectRef,
  presetId: string,
  resolvedPersonalTemplate?: Pick<PersonalTemplate, "ref" | "name">,
  storage?: Pick<Storage, "getItem" | "setItem">,
): {
  readonly preset: MotionSeriesPreset;
  readonly draft: MewqMotionDraftOptions | null;
  readonly promptPrefix: string;
} | null {
  const existing = listMotionSeriesPresets(scope, storage);
  const found = existing.find((item) => item.id === presetId);
  if (!found) return null;
  const nextEpisode = Math.min(9999, found.episodeNumber + 1);
  const updated: MotionSeriesPreset = {
    ...found,
    episodeNumber: nextEpisode,
    updatedAt: new Date().toISOString() as IsoDateTime,
  };
  writeSeriesList(
    scope,
    [updated, ...existing.filter((item) => item.id !== presetId)],
    storage,
  );
  const draft = applyMotionCreationRecipe(null, updated.recipe, resolvedPersonalTemplate);
  return {
    preset: updated,
    draft: draft ? { ...draft, firstVideo: true, restoreRememberedMusic: true } : null,
    promptPrefix: `[${updated.name} · EP${String(nextEpisode).padStart(2, "0")}] `,
  };
}
