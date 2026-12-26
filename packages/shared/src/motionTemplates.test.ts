import { describe, expect, it } from "vite-plus/test";
import {
  HISTORICAL_BEAT_TEMPLATE,
  MOTION_TEMPLATES,
  MOTION_TEMPLATE_SKILL_MAX,
  getMotionTemplateBrief,
  historicalBeatSkill,
  motionTemplateDraftSchema,
  motionTemplateStoryboard,
} from "./motionTemplates.ts";
import * as Schema from "effect/Schema";

describe("Motion template briefs", () => {
  it("requires the original track for the historical beat template and uses its measured duration", () => {
    const options = {
      template: "historical-engraving-beat" as const,
      fields: { heroName: "Zhou Yu", duration: "45" },
    };
    expect(getMotionTemplateBrief(options)).toMatchObject({
      status: "invalid",
      errors: { musicDuration: "required" },
    });
    expect(
      getMotionTemplateBrief(
        { ...options, musicAttachmentId: "audio", musicDurationSeconds: 12.4 },
        [{ id: "audio", name: "score.wav" }],
      ),
    ).toMatchObject({
      status: "ready",
      details: { durationSeconds: 12.4, durationMode: "music", music: { mode: "attachment" } },
    });
    const historicalTemplate = MOTION_TEMPLATES.find(({ id }) => id === HISTORICAL_BEAT_TEMPLATE);
    expect(historicalBeatSkill.length).toBeLessThanOrEqual(MOTION_TEMPLATE_SKILL_MAX);
    expect(historicalBeatSkill).toContain("beatRecoil");
    expect(historicalBeatSkill).toContain("具体数字");
    expect(historicalBeatSkill).toContain("遮挡人物面部");
    expect(historicalTemplate?.production?.skill).toBe(historicalBeatSkill);
  });

  it("keeps previous template selections readable and validates each new brief", () => {
    expect(
      Schema.decodeUnknownSync(motionTemplateDraftSchema)({ template: "harbor-letters" }),
    ).toEqual({
      template: "harbor-letters",
    });
    for (const template of MOTION_TEMPLATES.filter((template) => !template.production)) {
      expect(getMotionTemplateBrief({ template: template.id }).status).toBe("invalid");
      expect(
        getMotionTemplateBrief({
          template: template.id,
          fields: { [template.subject]: "  My topic  ", duration: "28.5" },
        }),
      ).toMatchObject({
        status: "ready",
        subject: "My topic",
        details: { durationSeconds: 28.5, music: { mode: "generate" } },
      });
    }
  });

  it("rejects blank subjects, out-of-range durations, and missing selected music files", () => {
    const options = { template: "hero-profile" as const, fields: { heroName: "Hua Mulan" } };
    expect(getMotionTemplateBrief({ ...options, fields: { heroName: "  " } })).toMatchObject({
      status: "invalid",
      errors: { heroName: "required" },
    });
    for (const duration of ["0", "301", "2e1", "NaN", "-1", "  "]) {
      expect(
        getMotionTemplateBrief({ ...options, fields: { ...options.fields, duration } }),
      ).toMatchObject({ status: "invalid", errors: { duration: expect.any(String) } });
    }
    expect(getMotionTemplateBrief({ ...options, musicAttachmentId: "removed" }, [])).toMatchObject({
      status: "invalid",
      errors: { music: "unavailable" },
    });
    expect(
      getMotionTemplateBrief({ ...options, musicAttachmentId: "bgm" }, [
        { id: "bgm", name: "theme.wav" },
      ]),
    ).toMatchObject({
      status: "ready",
      details: { music: { mode: "attachment", name: "theme.wav", id: "bgm" } },
    });
  });

  it("produces distinct versioned, frame-accurate starter scenes for all templates", () => {
    for (const template of MOTION_TEMPLATES.filter((template) => !template.production)) {
      for (const duration of ["0.5", "1.25", "15.75", "300"]) {
        const brief = getMotionTemplateBrief({
          template: template.id,
          fields: { [template.subject]: "中国", duration, ratio: "9:16" },
        });
        if (brief.status !== "ready") throw new Error("Expected a valid brief");
        const storyboard = motionTemplateStoryboard(brief);
        expect(storyboard.scenes[0]?.id).toBe(template.beats[0]);
        expect(new Set(storyboard.scenes.map(({ id }) => id)).size).toBe(storyboard.scenes.length);
        expect(storyboard.scenes.every(({ seconds }) => seconds >= 0.5 && seconds <= 30)).toBe(
          true,
        );
        expect(
          storyboard.scenes.reduce((frames, { seconds }) => frames + Math.round(seconds * 30), 0),
        ).toBe(Math.round(Number(duration) * 30));
        expect(storyboard.scenes[0]?.template).toEqual({
          id: template.id,
          version: 1,
          aspectRatio: "9:16",
        });
      }
    }
  });

  it("takes the track length for music timing and renders the edited accent", () => {
    const draft = {
      template: "hero-profile" as const,
      fields: { heroName: "Hua Mulan", duration: "28.5", accent: "#2670af" },
      durationMode: "music" as const,
      musicAttachmentId: "theme",
      musicDurationSeconds: 12.34,
    };
    const files = [{ id: "theme", name: "theme.wav" }];
    const brief = getMotionTemplateBrief(draft, files);
    expect(brief).toMatchObject({ status: "ready", details: { durationSeconds: 12.34 } });
    if (brief.status !== "ready") throw new Error("Expected a valid brief");
    expect(motionTemplateStoryboard(brief).scenes.map(({ accent }) => accent)).toEqual(
      Array.from({ length: 3 }, () => "#2670af"),
    );
    expect(getMotionTemplateBrief({ ...draft, musicDurationSeconds: 305 }, files)).toMatchObject({
      status: "invalid",
      errors: { duration: "invalid" },
    });
    expect(getMotionTemplateBrief({ ...draft, durationMode: "manual" }, files)).toMatchObject({
      status: "ready",
      details: { durationSeconds: 28.5 },
    });
  });
});
