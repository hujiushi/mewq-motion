import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type ModelSelection,
} from "@t3tools/contracts";
import type { MewqMotionDraftOptions } from "@t3tools/shared/motionTemplates";
import { describe, expect, it } from "vite-plus/test";
import {
  advanceSeriesPresetEpisode,
  applyMotionCreationRecipe,
  deleteMotionSeriesPreset,
  listMotionSeriesPresets,
  readMotionCreationRecipe,
  rememberMotionCreationRecipe,
  saveMotionSeriesPreset,
} from "./motionCreationRecipe";

const scope = {
  environmentId: EnvironmentId.make("environment"),
  projectId: ProjectId.make("project"),
};
const submittedAt = "2026-12-01T10:00:00.000Z";
const modelSelection: ModelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5",
  options: [{ id: "reasoning", value: "high" }],
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("motion creation recipe", () => {
  it("remembers only reusable options and explicit available skill names", () => {
    const storage = memoryStorage();
    rememberMotionCreationRecipe(
      scope,
      {
        submittedAt,
        draft: {
          template: "hero-profile",
          workflow: "storyboard",
          fields: {
            heroName: "Private subject",
            focus: "Private story",
            duration: "42.5",
            ratio: "9:16",
            accent: "#123456",
          },
          delivery: { cover: true, copy: true, coverRatio: "3:4", coverPrompt: "Private prompt" },
          templatePrompt: "Private template prompt",
          templateSkill: "Private template skill",
          durationMode: "manual",
          musicAttachmentId: "attachment-from-prior-turn",
          musicDurationSeconds: 42.25,
        },
        modelSelection,
        prompt: "My private script $shots $recut $shots $unknown @reference.pdf ",
        availableSkillNames: ["shots", "recut", "unused"],
      },
      storage,
    );

    expect(readMotionCreationRecipe(scope, storage)).toEqual({
      template: { kind: "built-in", id: "hero-profile", version: 1 },
      workflow: "storyboard",
      fields: { duration: "42.5", ratio: "9:16", accent: "#123456" },
      delivery: { cover: true, copy: true, coverRatio: "3:4" },
      durationMode: "manual",
      modelSelection,
      skills: ["shots", "recut"],
    });
    expect([...storage.values.values()].join("")).not.toMatch(/Private|private|unknown|attachment/);
  });

  it("keeps the latest successful setup scoped to one environment and project", () => {
    const storage = memoryStorage();
    const send = { submittedAt, modelSelection, prompt: "", availableSkillNames: [] };
    rememberMotionCreationRecipe(scope, { ...send, draft: { template: "hero-profile" } }, storage);
    rememberMotionCreationRecipe(
      scope,
      { ...send, draft: { template: "science-explainer" } },
      storage,
    );

    expect(readMotionCreationRecipe(scope, storage)?.template).toEqual({
      kind: "built-in",
      id: "science-explainer",
      version: 1,
    });
    expect(
      readMotionCreationRecipe({ ...scope, environmentId: EnvironmentId.make("other") }, storage),
    ).toBeNull();
    expect(
      readMotionCreationRecipe({ ...scope, projectId: ProjectId.make("other") }, storage),
    ).toBeNull();
  });

  it("keeps a newer setup when an older submission acknowledges later", () => {
    const storage = memoryStorage();
    const send = { modelSelection, prompt: "", availableSkillNames: [] };
    rememberMotionCreationRecipe(
      scope,
      {
        ...send,
        submittedAt: "2026-12-01T10:00:01.000Z",
        draft: { template: "science-explainer" },
      },
      storage,
    );
    rememberMotionCreationRecipe(
      scope,
      { ...send, submittedAt, draft: { template: "hero-profile" } },
      storage,
    );

    expect(readMotionCreationRecipe(scope, storage)?.template).toMatchObject({
      id: "science-explainer",
    });
  });

  it("keeps the current draft's subject and soundtrack for the same template", () => {
    const storage = memoryStorage();
    rememberMotionCreationRecipe(
      scope,
      {
        submittedAt,
        draft: {
          template: "hero-profile",
          fields: { heroName: "Previous subject", ratio: "9:16" },
        },
        modelSelection,
        prompt: "",
        availableSkillNames: [],
      },
      storage,
    );
    const current: MewqMotionDraftOptions = {
      template: "hero-profile",
      fields: { heroName: "Current subject", ratio: "16:9" },
      musicAttachmentId: "current-upload",
      musicDurationSeconds: 25,
    };
    const recipe = readMotionCreationRecipe(scope, storage)!;
    expect(applyMotionCreationRecipe(current, recipe)).toMatchObject({
      template: "hero-profile",
      fields: { heroName: "Current subject", ratio: "9:16" },
      musicAttachmentId: "current-upload",
      musicDurationSeconds: 25,
    });
    expect(applyMotionCreationRecipe(null, recipe)).toEqual({
      template: "hero-profile",
      fields: { ratio: "9:16" },
    });
  });

  it("requires the exact available personal template version and starts its fields empty", () => {
    const storage = memoryStorage();
    const ref = { id: "0c40c48d-8f6c-4dac-994f-3b4e222f1ac3", version: 2 };
    rememberMotionCreationRecipe(
      scope,
      {
        submittedAt,
        draft: {
          personalTemplate: { ref, name: "Private name", values: { topic: "Private subject" } },
          delivery: { cover: true, copy: false, coverPrompt: "Private prompt" },
        },
        modelSelection,
        prompt: "",
        availableSkillNames: [],
      },
      storage,
    );
    const recipe = readMotionCreationRecipe(scope, storage)!;
    expect([...storage.values.values()].join("")).not.toContain("Private");
    expect(
      applyMotionCreationRecipe(null, recipe, {
        ref: { ...ref, version: 3 },
        name: "Current name",
      }),
    ).toBeNull();
    expect(applyMotionCreationRecipe(null, recipe, { ref, name: "Current name" })).toEqual({
      personalTemplate: { ref, name: "Current name" },
      delivery: { cover: true, copy: false },
    });
  });

  it("ignores unusable storage and an unrecognized persisted version", () => {
    const storage = memoryStorage();
    rememberMotionCreationRecipe(
      scope,
      { submittedAt, draft: null, modelSelection, prompt: "", availableSkillNames: [] },
      storage,
    );
    const key = [...storage.values.keys()][0]!;
    storage.setItem(key, "invalid JSON");
    expect(readMotionCreationRecipe(scope, storage)).toBeNull();
    storage.setItem(key, JSON.stringify({ version: 3, modelSelection, skills: [] }));
    expect(readMotionCreationRecipe(scope, storage)).toBeNull();
  });

  it("saves named Series Presets with dualRatio and advances episode numbers for one-click continuation", () => {
    const storage = memoryStorage();
    rememberMotionCreationRecipe(
      scope,
      {
        submittedAt,
        draft: {
          template: "historical-engraving-beat",
          fields: { heroName: "孙立人", ratio: "9:16", dualRatio: true, accent: "#eab76f" },
          delivery: { cover: true, copy: true, coverRatio: "3:4" },
          musicAttachmentId: "bgm",
          musicDurationSeconds: 28,
        },
        modelSelection,
        prompt: "",
        availableSkillNames: [],
      },
      storage,
    );
    const recipe = readMotionCreationRecipe(scope, storage)!;
    expect(recipe.fields?.dualRatio).toBe(true);

    const saved = saveMotionSeriesPreset(
      scope,
      { name: "历史名将系列", recipe, updatedAt: submittedAt },
      storage,
    );
    expect(saved?.episodeNumber).toBe(1);
    expect(listMotionSeriesPresets(scope, storage)).toHaveLength(1);

    const nextEp = advanceSeriesPresetEpisode(scope, saved!.id, undefined, storage);
    expect(nextEp?.preset.episodeNumber).toBe(2);
    expect(nextEp?.promptPrefix).toBe("[历史名将系列 · EP02] ");
    expect(nextEp?.draft).toMatchObject({
      template: "historical-engraving-beat",
      firstVideo: true,
      restoreRememberedMusic: true,
      fields: { ratio: "9:16", dualRatio: true, accent: "#eab76f" },
      delivery: { cover: true, copy: true, coverRatio: "3:4" },
    });

    deleteMotionSeriesPreset(scope, saved!.id, storage);
    expect(listMotionSeriesPresets(scope, storage)).toEqual([]);
  });
});
