import {
  HISTORICAL_BEAT_TEMPLATE,
  MOTION_TEMPLATE_PROMPT_MAX,
  MOTION_TEMPLATE_SKILL_MAX,
  type MotionTemplateId,
} from "@t3tools/shared/motionTemplates";

export interface MotionTemplateOverrides {
  readonly templatePrompt?: string;
  readonly templateSkill?: string;
  readonly ratio?: "16:9" | "9:16";
}

function bounded(value: unknown, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= max ? text : undefined;
}

export function readLocalMotionTemplateOverrides(id: MotionTemplateId): MotionTemplateOverrides {
  try {
    if (id === HISTORICAL_BEAT_TEMPLATE) {
      const stored = JSON.parse(
        localStorage.getItem(`mewq:template-options:${id}`) ?? "null",
      ) as Record<string, unknown> | null;
      const templatePrompt = bounded(stored?.templatePrompt, MOTION_TEMPLATE_PROMPT_MAX);
      const templateSkill = bounded(stored?.templateSkill, MOTION_TEMPLATE_SKILL_MAX);
      const ratio = stored?.ratio;
      return {
        ...(templatePrompt !== undefined && { templatePrompt }),
        ...(templateSkill !== undefined && { templateSkill }),
        ...((ratio === "9:16" || ratio === "16:9") && { ratio }),
      };
    }
    const templatePrompt = bounded(
      localStorage.getItem(`mewq:template-prompt:${id}`),
      MOTION_TEMPLATE_PROMPT_MAX,
    );
    if (templatePrompt !== undefined) return { templatePrompt };
  } catch {
    return {};
  }
  return {};
}

export function saveLocalMotionTemplateOverrides(
  id: MotionTemplateId,
  options: MotionTemplateOverrides,
) {
  try {
    if (id === HISTORICAL_BEAT_TEMPLATE) {
      localStorage.setItem(`mewq:template-options:${id}`, JSON.stringify(options));
    } else {
      const key = `mewq:template-prompt:${id}`;
      if (options.templatePrompt === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, options.templatePrompt);
    }
    return true;
  } catch {
    return false;
  }
}
