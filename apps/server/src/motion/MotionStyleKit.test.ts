// @effect-diagnostics nodeBuiltinImport:off -- End-to-end Style Kit tests write temp fixtures and execute local FFmpeg and Playwright Chromium.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { describe, expect, it } from "@effect/vitest";
import {
  BUILTIN_STYLE_KIT_IDS,
  DARK_ENGRAVING_KIT_ID,
  HARBOR_LETTERS_KIT_ID,
  HERO_PROFILE_KIT_ID,
  HISTORICAL_TIMELINE_KIT_ID,
  MOTION_STYLE_KIT_ENGINE,
  SCIENCE_EXPLAINER_KIT_ID,
  type MotionEpisodeSpec,
} from "@t3tools/contracts";

import { compositionHtml } from "./MotionComposition.ts";
import { renderStyleKitCoverPng } from "./MotionDelivery.ts";
import {
  compileMotionStyleKitCover,
  compileMotionStyleKitEpisode,
} from "./MotionStyleKitCompiler.ts";
import {
  getBuiltinStyleKit,
  listBuiltinStyleKits,
  resolveKitMasterGrade,
} from "./MotionStyleKits.ts";
import { runMotionStyleQaGate } from "./MotionStyleQaGate.ts";
import { motionBrowserExecutable, motionToolExecutable } from "./MotionToolchain.ts";
import {
  analyzeMotionAudioBeats,
  inspectMotionStyleKit,
  renderMotionStyleKitEpisode,
  verifyMotionStyleQa,
} from "./MotionWorkspace.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);
const ffmpeg = motionToolExecutable("ffmpeg");

function makeSvgPlate(title: string, accent: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="#141110"/>
  <circle cx="840" cy="280" r="140" fill="none" stroke="${accent}" stroke-width="4" opacity="0.7"/>
  <path d="M120 720 L480 340 L920 680" fill="none" stroke="${accent}" stroke-width="3" opacity="0.5"/>
  <title>${title}</title>
</svg>`;
}

function makeSunLirenEpisode(platePaths: readonly [string, string, string]): MotionEpisodeSpec {
  return {
    kitId: DARK_ENGRAVING_KIT_ID,
    kitVersion: 2,
    title: "孙立人·仁安羌大捷",
    subject: "孙立人",
    ratio: "16:9",
    accent: "#eab76f",
    soundtrackMode: "lossless-original",
    scenes: [
      {
        id: "opening",
        archetype: "hero-monolith",
        kicker: "1942 · 缅甸战区",
        title: "仁安羌大捷",
        subtitle: "千余新三十八师官兵星夜驰援，直面数倍强敌。",
        startSeconds: 0,
        endSeconds: 3,
        palette: "obsidian-gold",
        fxMode: "ember",
        transitionIn: "monolith",
        beatIntensity: 0.9,
        highlightTerms: ["新三十八师", "数倍强敌"],
        plates: [
          {
            imagePath: platePaths[0],
            label: "仁安羌阵前",
            focalBox: { x: 0.62, y: 0.16, width: 0.24, height: 0.34 },
          },
        ],
      },
      {
        id: "assault",
        archetype: "plate-montage",
        kicker: "破晓突击",
        title: "三面仰攻拼杀",
        subtitle: "火炮压制与白刃冲锋交替推进，撕开日军封锁线。",
        startSeconds: 3,
        endSeconds: 6,
        palette: "crimson-iron",
        fxMode: "blitz",
        transitionIn: "slash",
        beatIntensity: 1.2,
        highlightTerms: ["白刃冲锋", "封锁线"],
        plates: [
          {
            imagePath: platePaths[1],
            label: "高地夺控",
            focalBox: { x: 0.6, y: 0.15, width: 0.26, height: 0.32 },
          },
          {
            imagePath: platePaths[2],
            label: "合围突围",
            focalBox: { x: 0.12, y: 0.16, width: 0.26, height: 0.32 },
          },
        ],
      },
      {
        id: "odds",
        archetype: "odds-versus-card",
        kicker: "兵力悬殊",
        title: "一团抗一师团",
        subtitle: "以寡敌众硬生生撕开生路，救出被困盟军与平民。",
        startSeconds: 6,
        endSeconds: 9,
        palette: "ember-bronze",
        fxMode: "gold",
        transitionIn: "zoom-slam",
        beatIntensity: 1.0,
        highlightTerms: ["以寡敌众", "盟军"],
        stat: {
          leftLabel: "中国远征军 113 团",
          leftValue: "约 1,100 人",
          rightLabel: "日军第 33 师团",
          rightValue: "约 7,000 人",
          verdict: "解围 7,000 余名英军与 500 余名记者教士",
        },
      },
      {
        id: "route",
        archetype: "tactical-route",
        kicker: "战线推演",
        title: "强渡宾河路线",
        subtitle: "沿油田高地逐点夺回要隘，打通英军北撤通道。",
        startSeconds: 9,
        endSeconds: 12,
        palette: "steel-cyan",
        fxMode: "rain",
        transitionIn: "flash-cut",
        beatIntensity: 0.85,
        highlightTerms: ["宾河", "油田高地"],
        routePoints: [
          { label: "巧克帕当", x: 0.12, y: 0.68, year: "4月17日" },
          { label: "宾河北岸", x: 0.48, y: 0.34, year: "4月18日" },
          { label: "仁安羌油田", x: 0.86, y: 0.56, year: "4月19日" },
        ],
      },
      {
        id: "honor",
        archetype: "medal-monument",
        kicker: "盟军嘉奖",
        title: "帝国司令勋章",
        subtitle: "战后获颁英美多枚勋章，震动同盟国战区。",
        startSeconds: 12,
        endSeconds: 15,
        palette: "obsidian-gold",
        fxMode: "gold",
        transitionIn: "monolith",
        beatIntensity: 0.75,
        highlightTerms: ["勋章", "同盟国"],
        sourceNote: "据英国战时档案与《新三十八师缅甸战役纪实》",
      },
      {
        id: "closing",
        archetype: "quote-closing",
        kicker: "史实回响",
        title: "以血肉铸就盟军转折",
        subtitle: "这一战改写了中国军队在国际战场上的声望。",
        startSeconds: 15,
        endSeconds: 18,
        palette: "ashen-silver",
        fxMode: "ash",
        transitionIn: "fade",
        beatIntensity: 0.4,
        allowPause: true,
        highlightTerms: ["国际战场"],
        sourceNote: "资料来源：英国国家档案馆 Burma Campaign 1942 战报",
      },
    ],
    sources: ["英国国家档案馆 1942 缅甸战报", "中国远征军仁安羌战役史料"],
  };
}

function makeHuoQubingEpisode(platePaths: readonly [string, string, string]): MotionEpisodeSpec {
  return {
    kitId: DARK_ENGRAVING_KIT_ID,
    kitVersion: 2,
    title: "霍去病·封狼居胥",
    subject: "霍去病",
    ratio: "9:16",
    accent: "#eab76f",
    soundtrackMode: "lossless-original",
    scenes: [
      {
        id: "opening",
        archetype: "hero-monolith",
        kicker: "西汉 · 元狩四年",
        title: "冠军侯北伐",
        subtitle: "二十二岁领五万精骑，直指漠北王庭。",
        startSeconds: 0,
        endSeconds: 3,
        palette: "obsidian-gold",
        fxMode: "ember",
        transitionIn: "monolith",
        beatIntensity: 0.9,
        highlightTerms: ["二十二岁", "五万精骑"],
        plates: [
          {
            imagePath: platePaths[0],
            label: "代郡出塞",
            focalBox: { x: 0.3, y: 0.14, width: 0.4, height: 0.24 },
          },
        ],
      },
      {
        id: "charge",
        archetype: "plate-montage",
        kicker: "长途奔袭",
        title: "两千里穿插",
        subtitle: "轻骑断粮疾驰，遇敌即以重阵破锋。",
        startSeconds: 3,
        endSeconds: 6,
        palette: "crimson-iron",
        fxMode: "blitz",
        transitionIn: "slash",
        beatIntensity: 1.25,
        highlightTerms: ["轻骑", "破锋"],
        plates: [
          {
            imagePath: platePaths[1],
            label: "左贤王部激战",
            focalBox: { x: 0.28, y: 0.14, width: 0.44, height: 0.24 },
          },
          {
            imagePath: platePaths[2],
            label: "临瀚海勒石",
            focalBox: { x: 0.32, y: 0.15, width: 0.36, height: 0.22 },
          },
        ],
      },
      {
        id: "tally",
        archetype: "odds-versus-card",
        kicker: "史记战果",
        title: "漠北战功录",
        subtitle: "一战斩俘七万余，左贤王遁逃远方。",
        startSeconds: 6,
        endSeconds: 9,
        palette: "ember-bronze",
        fxMode: "gold",
        transitionIn: "zoom-slam",
        beatIntensity: 1.0,
        highlightTerms: ["七万余"],
        stat: {
          leftLabel: "汉军出塞骑兵",
          leftValue: "50,000 骑",
          rightLabel: "斩首捕虏",
          rightValue: "70,443 级",
          verdict: "匈奴远遁，漠南无王庭",
        },
      },
      {
        id: "march",
        archetype: "tactical-route",
        kicker: "进军图志",
        title: "代郡至狼居胥",
        subtitle: "自代郡北出两千余里，直抵瀚海之滨。",
        startSeconds: 9,
        endSeconds: 12,
        palette: "steel-cyan",
        fxMode: "rain",
        transitionIn: "flash-cut",
        beatIntensity: 0.85,
        highlightTerms: ["代郡", "瀚海"],
        routePoints: [
          { label: "代郡", x: 0.18, y: 0.78, year: "前119年春" },
          { label: "狼居胥山", x: 0.56, y: 0.42, year: "封禅祭天" },
          { label: "瀚海", x: 0.84, y: 0.2, year: "临海而还" },
        ],
      },
      {
        id: "stele",
        archetype: "medal-monument",
        kicker: "封狼居胥",
        title: "大司马骠骑将军",
        subtitle: "封狼居胥，禅于姑衍，登临瀚海。",
        startSeconds: 12,
        endSeconds: 15,
        palette: "obsidian-gold",
        fxMode: "gold",
        transitionIn: "monolith",
        beatIntensity: 0.75,
        highlightTerms: ["封狼居胥", "登临瀚海"],
        sourceNote: "《史记·卫将军骠骑列传》",
      },
      {
        id: "epilogue",
        archetype: "quote-closing",
        kicker: "千载传诵",
        title: "匈奴未灭，何以家为",
        subtitle: "少年将军的绝唱，成为两千年边塞精神象征。",
        startSeconds: 15,
        endSeconds: 18,
        palette: "ashen-silver",
        fxMode: "ash",
        transitionIn: "fade",
        beatIntensity: 0.35,
        allowPause: true,
        highlightTerms: ["边塞精神"],
        sourceNote: "《史记·卫将军骠骑列传》《汉书·霍去病传》",
      },
    ],
    sources: ["《史记·卫将军骠骑列传》", "《汉书·霍去病传》"],
  };
}

describe("Motion Style Kit compiler & 4-layer Style QA gate", () => {
  it("compiles two distinct historical themes with identical locked tokens, all 6 archetypes, zero Math.random, and passing Gate 1", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "mewq-kit-"));
    const platesDir = NodePath.join(dir.path, "plates");
    await NodeFSP.mkdir(platesDir, { recursive: true });
    const plateRel = ["plates/p1.svg", "plates/p2.svg", "plates/p3.svg"] as const;
    await Promise.all([
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[0]), makeSvgPlate("P1", "#eab76f")),
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[1]), makeSvgPlate("P2", "#e05a47")),
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[2]), makeSvgPlate("P3", "#62c5d9")),
    ]);

    const kits = listBuiltinStyleKits();
    expect(kits.length).toBeGreaterThanOrEqual(1);
    const kit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2);
    expect(kit).toBeDefined();
    expect(kit!.engine).toBe(MOTION_STYLE_KIT_ENGINE);
    expect(kit!.palettes).toHaveLength(5);
    expect(kit!.archetypes).toHaveLength(6);
    expect(kit!.fxModes).toHaveLength(5);
    expect(kit!.transitions).toHaveLength(5);

    const beats = {
      durationSeconds: 18,
      hits: [0.5, 3.0, 4.5, 6.0, 9.0, 12.0, 15.0],
      soft: [1.5, 7.5, 10.5, 13.5],
    };

    const sunEp = makeSunLirenEpisode(plateRel);
    const huoEp = makeHuoQubingEpisode(plateRel);

    const sunCompiled = compileMotionStyleKitEpisode({
      kit: kit!,
      episode: sunEp,
      beats,
      fonts: { display: "C:/fonts/display.woff2", body: "C:/fonts/body.ttf" },
    });
    const sunCompiledAgain = compileMotionStyleKitEpisode({
      kit: kit!,
      episode: sunEp,
      beats,
      fonts: { display: "C:/fonts/display.woff2", body: "C:/fonts/body.ttf" },
    });
    const huoCompiled = compileMotionStyleKitEpisode({
      kit: kit!,
      episode: huoEp,
      beats,
      fonts: { display: "C:/fonts/display.woff2", body: "C:/fonts/body.ttf" },
    });

    // Strict determinism & zero Math.random
    expect(sunCompiled.html).toBe(sunCompiledAgain.html);
    expect(sunCompiled.css).toBe(sunCompiledAgain.css);
    expect(sunCompiled.script).toBe(sunCompiledAgain.script);
    expect(sunCompiled.script).not.toContain("Math.random");
    expect(huoCompiled.script).not.toContain("Math.random");

    // Both themes share identical locked tokens, palette definitions, timelines, and @font-face locking
    for (const compiled of [sunCompiled, huoCompiled]) {
      expect(compiled.css).toContain('url("./fonts/display.woff2") format("woff2")');
      expect(compiled.css).toContain('url("./fonts/body.ttf") format("truetype")');
      expect(compiled.copiedFonts).toHaveLength(2);
      for (const palette of kit!.palettes) {
        expect(compiled.css).toContain(`[data-palette="${palette.id}"]`);
      }
      expect(compiled.html).toContain('data-kit-id="dark-engraving-beat"');
      expect(compiled.html).toContain('data-kit-version="2"');
      expect(compiled.html).toContain("archetype-hero-monolith");
      expect(compiled.html).toContain("archetype-plate-montage");
      expect(compiled.html).toContain("archetype-odds-versus-card");
      expect(compiled.html).toContain("archetype-tactical-route");
      expect(compiled.html).toContain("archetype-medal-monument");
      expect(compiled.html).toContain("archetype-quote-closing");
      expect(compiled.html).toContain("data-focal-box=");
      expect(compiled.html).toContain("route-path-main");
      expect(compiled.html).toContain("versus-verdict");
      expect(compiled.html).toContain("monument-crest");
      expect(compiled.html).toContain("quote-attribution");
      expect(compiled.script).toContain("window.__timelines.main = timeline");
      expect(compiled.script).toContain("window.__timelines.engraving = timeline");
      expect(compiled.script).toContain("window.__mewqKitMeta = KIT_DATA");
      expect(compiled.durationSeconds).toBe(18);
      expect(compiled.storyboard.scenes).toHaveLength(6);
    }

    expect({ w: sunCompiled.width, h: sunCompiled.height }).toEqual({ w: 1920, h: 1080 });
    expect({ w: huoCompiled.width, h: huoCompiled.height }).toEqual({ w: 1080, h: 1920 });

    // Excess property rejected strictly
    expect(() =>
      compileMotionStyleKitEpisode({
        kit: kit!,
        episode: { ...sunEp, unexpectedField: true },
      }),
    ).toThrow();

    // Gate 1 passes for both themes with real workspace plate files
    const sunGate1 = await runMotionStyleQaGate({
      kit: kit!,
      episode: sunEp,
      projectRoot: dir.path,
    });
    const huoGate1 = await runMotionStyleQaGate({
      kit: kit!,
      episode: huoEp,
      projectRoot: dir.path,
    });
    expect(sunGate1.passed).toBe(true);
    expect(sunGate1.gates.schema).toBe("pass");
    expect(huoGate1.passed).toBe(true);
    expect(huoGate1.gates.schema).toBe("pass");
  });

  it("blocks Gate 1 negative cases: overly long title, timeline gap, missing stat, dense subtitle warning, and invalid plate paths", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "mewq-g1-"));
    const kit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;

    const brokenEpisode: MotionEpisodeSpec = {
      kitId: DARK_ENGRAVING_KIT_ID,
      kitVersion: 2,
      title: "负例测试",
      subject: "测试",
      ratio: "16:9",
      scenes: [
        {
          id: "too-long-title",
          archetype: "hero-monolith",
          title: "这是一段故意超过二十四个汉字上限的超级长标题用来触发拦截",
          subtitle: "这是一段在短短一秒内塞入极高阅读密度汉字用来触发密字幕提醒的测试文案内容",
          startSeconds: 0,
          endSeconds: 1,
          plates: [{ imagePath: "plates/does-not-exist.png" }],
        },
        {
          id: "gap-and-no-stat",
          archetype: "odds-versus-card",
          title: "缺少数据卡",
          subtitle: "缺少兵力对比结构并且与上一幕存在时间断档。",
          startSeconds: 2.5,
          endSeconds: 5,
          plates: [{ imagePath: "../outside-secret.png" }],
        },
      ],
    };

    const report = await runMotionStyleQaGate({
      kit,
      episode: brokenEpisode,
      projectRoot: dir.path,
    });
    expect(report.passed).toBe(false);
    expect(report.gates.schema).toBe("block");
    const codes = report.issues.map((issue) => issue.code);
    expect(codes).toContain("title-too-long");
    expect(codes).toContain("non-contiguous-timeline");
    expect(codes).toContain("missing-stat");
    expect(codes).toContain("subtitle-dense");
    expect(codes).toContain("plate-file-missing");
    expect(codes).toContain("plate-path-outside-workspace");
    expect(report.issues.find((i) => i.code === "subtitle-dense")?.severity).toBe("warn");

    // renderMotionStyleKitEpisode returns passed:false immediately on Gate 1 block with zero files written
    const blockedRender = await renderMotionStyleKitEpisode(dir.path, "g1-thread", {
      episode: brokenEpisode,
    });
    expect(blockedRender.passed).toBe(false);
    expect(blockedRender.takeId).toBeUndefined();
    expect(blockedRender.qaReport.gates.schema).toBe("block");
  });

  it("runs real Playwright Gate 2 DOM layout checks: passes dual themes and blocks text overflow and focalBox occlusion with sceneId/selector/fixHint", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "mewq-g2-"));
    const kit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;
    const platesDir = NodePath.join(dir.path, "plates");
    await NodeFSP.mkdir(platesDir, { recursive: true });
    const plateRel = ["plates/p1.svg", "plates/p2.svg", "plates/p3.svg"] as const;
    await Promise.all([
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[0]), makeSvgPlate("P1", "#eab76f")),
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[1]), makeSvgPlate("P2", "#e05a47")),
      NodeFSP.writeFile(NodePath.join(dir.path, plateRel[2]), makeSvgPlate("P3", "#62c5d9")),
    ]);

    const sunEp = makeSunLirenEpisode(plateRel);
    const huoEp = makeHuoQubingEpisode(plateRel);

    const writeCompiled = async (subdir: string, ep: MotionEpisodeSpec) => {
      const outDir = NodePath.join(dir.path, subdir);
      await NodeFSP.mkdir(NodePath.join(outDir, "plates"), { recursive: true });
      for (const rel of plateRel) {
        await NodeFSP.copyFile(NodePath.join(dir.path, rel), NodePath.join(outDir, rel));
      }
      const compiled = compileMotionStyleKitEpisode({ kit, episode: ep });
      const htmlPath = NodePath.join(outDir, "index.html");
      await Promise.all([
        NodeFSP.writeFile(htmlPath, compiled.html),
        NodeFSP.writeFile(NodePath.join(outDir, "style-kit.css"), compiled.css),
        NodeFSP.writeFile(NodePath.join(outDir, "style-kit.js"), compiled.script),
      ]);
      return { outDir, htmlPath, compiled };
    };

    const sunOut = await writeCompiled("sun-16x9", sunEp);
    const huoOut = await writeCompiled("huo-9x16", huoEp);

    // Missing browser falls back gracefully to skipped without crashing
    const skipped = await runMotionStyleQaGate({
      kit,
      episode: sunEp,
      projectRoot: dir.path,
      htmlPath: sunOut.htmlPath,
      browserExecutable: null,
    });
    expect(skipped.gates.layout).toBe("skipped");
    expect(skipped.passed).toBe(true);

    const browser = motionBrowserExecutable();
    if (!browser) return;

    // Both healthy themes pass Gate 2 with zero overflow, zero safe-zone breach, and zero focal-box occlusion
    const sunReport = await runMotionStyleQaGate({
      kit,
      episode: sunEp,
      projectRoot: dir.path,
      htmlPath: sunOut.htmlPath,
    });
    expect(sunReport.issues.filter((i) => i.gate === 2)).toEqual([]);
    expect(sunReport.gates.layout).toBe("pass");
    expect(sunReport.passed).toBe(true);

    const huoReport = await runMotionStyleQaGate({
      kit,
      episode: huoEp,
      projectRoot: dir.path,
      htmlPath: huoOut.htmlPath,
    });
    expect(huoReport.issues.filter((i) => i.gate === 2)).toEqual([]);
    expect(huoReport.gates.layout).toBe("pass");
    expect(huoReport.passed).toBe(true);

    // Deliberate negative case 1: text overflow inside #scene-opening h1
    const overflowHtml = sunOut.compiled.html.replace(
      '<h1 style="font-size:',
      '<h1 style="white-space: nowrap; width: 120px; overflow: hidden; font-size:',
    );
    const overflowHtmlPath = NodePath.join(sunOut.outDir, "overflow.html");
    await NodeFSP.writeFile(overflowHtmlPath, overflowHtml);
    const overflowReport = await runMotionStyleQaGate({
      kit,
      episode: sunEp,
      projectRoot: dir.path,
      htmlPath: overflowHtmlPath,
    });
    expect(overflowReport.passed).toBe(false);
    expect(overflowReport.gates.layout).toBe("block");
    const overflowIssue = overflowReport.issues.find((i) => i.code === "text-overflow");
    expect(overflowIssue).toMatchObject({
      gate: 2,
      severity: "block",
      sceneId: "opening",
      selector: expect.stringContaining("#scene-opening"),
      fixHint: expect.any(String),
    });

    // Deliberate negative case 2: focalBox placed directly under the headline block
    const occludedHtml = sunOut.compiled.html.replace(
      'data-focal-box="0.62,0.16,0.24,0.34"',
      'data-focal-box="0.06,0.30,0.40,0.35"',
    );
    const occludedHtmlPath = NodePath.join(sunOut.outDir, "occluded.html");
    await NodeFSP.writeFile(occludedHtmlPath, occludedHtml);
    const occludedReport = await runMotionStyleQaGate({
      kit,
      episode: sunEp,
      projectRoot: dir.path,
      htmlPath: occludedHtmlPath,
    });
    expect(occludedReport.passed).toBe(false);
    expect(occludedReport.gates.layout).toBe("block");
    const occlusionIssue = occludedReport.issues.find((i) => i.code === "focal-box-occlusion");
    expect(occlusionIssue).toMatchObject({
      gate: 2,
      severity: "block",
      sceneId: "opening",
      selector: expect.stringContaining("#scene-opening"),
      fixHint: expect.any(String),
    });
  });

  it("runs real FFmpeg Gate 3 & Gate 4 checks on healthy dark engraving, pure black, and overexposed videos plus workspace helpers", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "mewq-g34-"));
    const kit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;

    const episode: MotionEpisodeSpec = {
      kitId: DARK_ENGRAVING_KIT_ID,
      kitVersion: 2,
      title: "音画质检测试",
      subject: "测试",
      ratio: "16:9",
      scenes: [
        {
          id: "intro",
          archetype: "hero-monolith",
          title: "暗黑版画测试",
          subtitle: "保持深炭底色与克制高光层次。",
          startSeconds: 0,
          endSeconds: 2,
          beatIntensity: 0.9,
        },
        {
          id: "climax",
          archetype: "quote-closing",
          title: "稳健收束幕",
          subtitle: "蓄力留白场景允许短暂停顿。",
          startSeconds: 2,
          endSeconds: 4,
          beatIntensity: 0.85,
          allowPause: true,
        },
      ],
    };

    // 1. Healthy dark-engraving video (#1a1512 charcoal + moving golden accent bar + clean -16dBFS audio)
    const healthyVideo = NodePath.join(dir.path, "healthy.mp4");
    await execFile(ffmpeg, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "color=c=#1a1512:s=320x180:r=30:d=4",
      "-f",
      "lavfi",
      "-i",
      "color=c=#eab76f:s=72x52:r=30:d=4",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=0.18*sin(2*PI*220*t):d=4",
      "-filter_complex",
      "[0:v][1:v]overlay=x='40+mod(t*60,160)':y=54[v]",
      "-map",
      "[v]",
      "-map",
      "2:a",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      healthyVideo,
    ]);

    const sheetPath = NodePath.join(dir.path, "qa-contact-sheet.jpg");
    const healthyReport = await runMotionStyleQaGate({
      kit,
      episode,
      projectRoot: dir.path,
      videoPath: healthyVideo,
      durationSeconds: 4,
      contactSheetOutputPath: sheetPath,
      beats: { hits: [0.5, 2.0, 3.5] },
    });
    expect(healthyReport.passed).toBe(true);
    expect(healthyReport.gates.fingerprint).toBe("pass");
    expect(healthyReport.gates.technical).toBe("pass");
    expect(healthyReport.frameSamples).toHaveLength(2);
    expect(healthyReport.frameSamples?.[0]?.edgeBlackPct).toBe(0);
    expect(healthyReport.integratedLufs).toBeDefined();
    expect(healthyReport.truePeakDbtp).toBeDefined();
    expect((await NodeFSP.stat(sheetPath)).size).toBeGreaterThan(500);

    // Beat misalignment warning when high-impact scene cut is far off strong beats
    const misalignedReport = await runMotionStyleQaGate({
      kit,
      episode,
      projectRoot: dir.path,
      videoPath: healthyVideo,
      durationSeconds: 4,
      beats: { hits: [0.5, 2.5] },
    });
    expect(misalignedReport.issues.some((i) => i.code === "beat-cut-misaligned")).toBe(true);

    // 2. Pure black video triggers Gate 3 luma-too-dark + edge-black-bleed and Gate 4 black-screen
    const blackVideo = NodePath.join(dir.path, "black.mp4");
    await execFile(ffmpeg, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=160x90:r=30:d=2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      blackVideo,
    ]);
    const blackReport = await runMotionStyleQaGate({
      kit,
      episode: {
        ...episode,
        scenes: [episode.scenes[0]!],
      },
      videoPath: blackVideo,
      durationSeconds: 2,
    });
    expect(blackReport.passed).toBe(false);
    expect(blackReport.gates.fingerprint).toBe("block");
    expect(blackReport.gates.technical).toBe("block");
    expect(blackReport.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["luma-too-dark", "edge-black-bleed", "black-screen"]),
    );

    // 3. Overexposed white video triggers Gate 3 highlight-overexposed + luma-too-bright
    const whiteVideo = NodePath.join(dir.path, "white.mp4");
    await execFile(ffmpeg, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "color=c=white:s=160x90:r=30:d=2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      whiteVideo,
    ]);
    const whiteReport = await runMotionStyleQaGate({
      kit,
      episode: {
        ...episode,
        scenes: [episode.scenes[0]!],
      },
      videoPath: whiteVideo,
      durationSeconds: 2,
    });
    expect(whiteReport.passed).toBe(false);
    expect(whiteReport.gates.fingerprint).toBe("block");
    expect(whiteReport.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["highlight-overexposed", "luma-too-bright"]),
    );

    // 4. Workspace helpers: inspectMotionStyleKit, analyzeMotionAudioBeats, verifyMotionStyleQa
    const kitInfo = await inspectMotionStyleKit();
    expect(kitInfo.kit.id).toBe(DARK_ENGRAVING_KIT_ID);
    expect(kitInfo.kit.version).toBe(2);

    const pulseWav = NodePath.join(dir.path, "pulses.wav");
    await execFile(ffmpeg, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=0.7*sin(2*PI*110*t)*lt(mod(t\\,0.5)\\,0.06):d=3",
      pulseWav,
    ]);
    const beatInfo = await analyzeMotionAudioBeats(dir.path, "qa-thread", {
      path: "pulses.wav",
      fileName: "pulses.wav",
      projectRelative: true,
    });
    expect(beatInfo.audioHash).toMatch(/^[0-9a-f]{64}$/);
    expect(beatInfo.durationSeconds).toBe(3);
    expect(beatInfo.strongBeats + beatInfo.softBeats).toBeGreaterThan(0);

    const verified = await verifyMotionStyleQa(dir.path, "qa-thread", {
      episode,
      videoPath: "healthy.mp4",
    });
    expect(verified.passed).toBe(true);
    expect(verified.gates.fingerprint).toBe("pass");
    expect(verified.gates.technical).toBe("pass");
  });

  it("upgrades all 5 built-in templates to L1/L2 Style Kits with masterGrade, L2 customSlot sanitization, same-token cover.html/PNG, and retires 3-ring MotionComposition", async () => {
    await using dir = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "mewq-5kits-"),
    );

    const kits = listBuiltinStyleKits();
    expect(kits.map((k) => k.id)).toEqual([...BUILTIN_STYLE_KIT_IDS]);
    for (const kit of kits) {
      expect(kit.freedom).toBe("L2");
      expect(kit.allowCustomSlot).toBe(true);
      expect(kit.masterGrade).toBeDefined();
      expect(resolveKitMasterGrade(kit)).toBeDefined();
    }

    // Legacy MotionComposition.ts now delegates to real Style Kit tokens with zero 3-ring .orbit markup
    for (const templateId of [
      "historical-engraving-beat",
      "hero-profile",
      "historical-timeline",
      "science-explainer",
      "harbor-letters",
    ] as const) {
      const legacyHtml = compositionHtml("测试主题", {
        id: "opening",
        title: "第一幕",
        caption: "确定性风格套件输出",
        seconds: 3,
        template: { id: templateId, version: 1, aspectRatio: "16:9" },
      });
      expect(legacyHtml).toContain("data-kit-id=");
      expect(legacyHtml).toContain("window.__timelines.main = timeline");
      expect(legacyHtml).not.toContain('class="orbit"');
      expect(legacyHtml).not.toContain("Math.random");
    }

    // Build real episodes covering all 4 newly upgraded kits + new archetypes + clean L2 SVG customSlot
    const episodes: MotionEpisodeSpec[] = [
      {
        kitId: HERO_PROFILE_KIT_ID,
        kitVersion: 2,
        title: "花木兰·代父从军",
        subject: "花木兰",
        ratio: "16:9",
        scenes: [
          {
            id: "profile-open",
            archetype: "hero-monolith",
            kicker: "北魏 · 人物志",
            title: "万里赴戎机",
            subtitle: "档案纪实风格呈现传奇人物与时代背景。",
            startSeconds: 0,
            endSeconds: 3,
            palette: "archival-sepia",
            fxMode: "dust",
          },
          {
            id: "profile-chronicle",
            archetype: "timeline-chronicle",
            title: "生平转折节点",
            subtitle: "十二载边塞征战后辞官归乡。",
            startSeconds: 3,
            endSeconds: 6,
            palette: "museum-slate",
            timelineEvents: [
              { year: "起程", title: "代父出征", detail: "东市买骏马，西市买鞍鞯" },
              { year: "转折", title: "朔气传金柝", detail: "将军百战死，壮士十年归" },
              { year: "传承", title: "辞赏还乡", detail: "不用尚书郎，愿驰千里足" },
            ],
          },
        ],
      },
      {
        kitId: HISTORICAL_TIMELINE_KIT_ID,
        kitVersion: 2,
        title: "张骞出使西域",
        subject: "丝绸之路",
        ratio: "16:9",
        scenes: [
          {
            id: "silk-timeline",
            archetype: "timeline-chronicle",
            kicker: "西汉 · 丝路编年",
            title: "凿空西域十三年",
            subtitle: "打通中原与中亚之间的陆上通道。",
            startSeconds: 0,
            endSeconds: 3,
            palette: "atlas-amber",
            fxMode: "dust",
            timelineEvents: [
              { year: "前138年", title: "奉命出长安", detail: "百余人西行寻访大月氏" },
              { year: "前126年", title: "返抵汉庭", detail: "历尽十三年仅二人归来" },
              { year: "前119年", title: "二次通西域", detail: "丝绸之路正式贯通" },
            ],
          },
          {
            id: "silk-map",
            archetype: "tactical-route",
            title: "河西走廊至葱岭",
            subtitle: "自长安西出河西，跨越葱岭抵大宛。",
            startSeconds: 3,
            endSeconds: 6,
            palette: "silk-indigo",
            routePoints: [
              { label: "长安", x: 0.14, y: 0.62, year: "前138年" },
              { label: "敦煌", x: 0.48, y: 0.44, year: "河西" },
              { label: "大宛", x: 0.84, y: 0.36, year: "中亚" },
            ],
          },
        ],
      },
      {
        kitId: SCIENCE_EXPLAINER_KIT_ID,
        kitVersion: 2,
        title: "彩虹是如何形成的",
        subject: "光学色散",
        ratio: "16:9",
        scenes: [
          {
            id: "sci-diagram",
            archetype: "diagram-steps",
            kicker: "光学原理 · 折射与色散",
            title: "水滴内的三次光路",
            subtitle: "白光在水滴中经历折射、反射与二次折射分离出七色光谱。",
            startSeconds: 0,
            endSeconds: 3,
            palette: "lab-mint",
            fxMode: "grid-pulse",
            diagramSteps: [
              { step: "01", title: "入射折射", detail: "太阳光进入雨滴", metric: "n ≈ 1.33" },
              { step: "02", title: "内壁全反射", detail: "光线在背面折返", metric: "42° 红光" },
              { step: "03", title: "出射色散", detail: "不同波长分离出射", metric: "40° 紫光" },
            ],
            customSlot: {
              svg: '<svg viewBox="0 0 320 90" xmlns="http://www.w3.org/2000/svg"><line x1="16" y1="45" x2="120" y2="45" stroke="#188d87" stroke-width="4"/><circle cx="160" cy="45" r="32" fill="none" stroke="#188d87" stroke-width="3"/><line x1="192" y1="45" x2="300" y2="26" stroke="#d96b27" stroke-width="3"/></svg>',
              caption: "球形水滴折射光路示意",
              placement: "center",
            },
          },
        ],
      },
      {
        kitId: HARBOR_LETTERS_KIT_ID,
        kitVersion: 2,
        title: "青岛老城海港来信",
        subject: "青岛老城",
        ratio: "9:16",
        scenes: [
          {
            id: "harbor-card",
            archetype: "postcard-closing",
            kicker: "胶州湾 · 海岸漫步",
            title: "红瓦绿树与晚风",
            subtitle: "沿着老街走到栈桥尽头，寄出一张带海盐味的明信片。",
            startSeconds: 0,
            endSeconds: 3,
            palette: "sunlit-postcard",
            fxMode: "sea-breeze",
            postcard: {
              location: "QINGDAO · 36.06°N",
              date: "AUTUMN",
              postmark: "HARBOR POST",
              signOff: "寄自黄海之滨",
            },
          },
        ],
      },
    ];

    const browser = motionBrowserExecutable();
    for (const ep of episodes) {
      const kit = getBuiltinStyleKit(ep.kitId, ep.kitVersion)!;
      const compiled = compileMotionStyleKitEpisode({ kit, episode: ep });
      expect(compiled.script).not.toContain("Math.random");
      const outDir = NodePath.join(dir.path, ep.kitId);
      await NodeFSP.mkdir(outDir, { recursive: true });
      const htmlPath = NodePath.join(outDir, "index.html");
      await Promise.all([
        NodeFSP.writeFile(htmlPath, compiled.html),
        NodeFSP.writeFile(NodePath.join(outDir, "style-kit.css"), compiled.css),
        NodeFSP.writeFile(NodePath.join(outDir, "style-kit.js"), compiled.script),
      ]);
      const qa = await runMotionStyleQaGate({
        kit,
        episode: ep,
        projectRoot: dir.path,
        htmlPath,
        ...(browser ? {} : { browserExecutable: null }),
      });
      expect(qa.issues.filter((i) => i.severity === "block"), ep.kitId).toEqual([]);
      expect(qa.passed, ep.kitId).toBe(true);
    }

    // L2 customSlot rejects unsafe SVG payloads (<script>, onload=, external URLs)
    const sciKit = getBuiltinStyleKit(SCIENCE_EXPLAINER_KIT_ID, 2)!;
    const unsafeSlotReport = await runMotionStyleQaGate({
      kit: sciKit,
      episode: {
        kitId: SCIENCE_EXPLAINER_KIT_ID,
        kitVersion: 2,
        title: "不安全插槽测试",
        subject: "测试",
        ratio: "16:9",
        scenes: [
          {
            id: "xss",
            archetype: "hero-monolith",
            title: "拦截测试",
            subtitle: "含脚本或外链的自定义插槽应被 Gate 1 拦截。",
            startSeconds: 0,
            endSeconds: 2,
            customSlot: {
              svg: '<svg onload="alert(1)"><script>fetch("https://evil.test")</script></svg>',
            },
          },
        ],
      },
    });
    expect(unsafeSlotReport.passed).toBe(false);
    expect(unsafeSlotReport.gates.schema).toBe("block");
    expect(unsafeSlotReport.issues.some((i) => i.code.startsWith("custom-slot-"))).toBe(true);

    // Same-token cover.html compiler & real Chromium PNG cover renderer
    const engravingKit = getBuiltinStyleKit(DARK_ENGRAVING_KIT_ID, 2)!;
    const compiledCover = compileMotionStyleKitCover({
      kit: engravingKit,
      title: "孙立人·仁安羌大捷",
      subtitle: "千余官兵力破日军师团，救出七千盟军",
      kicker: "1942 · 缅甸战区",
      ratio: "3:4",
      paletteId: "obsidian-gold",
    });
    expect(compiledCover.width).toBe(900);
    expect(compiledCover.height).toBe(1200);
    expect(compiledCover.html).toContain('data-kit-id="dark-engraving-beat"');
    expect(compiledCover.html).toContain("#eab76f");

    if (browser) {
      const pngPath = NodePath.join(dir.path, "same-token-cover-3x4.png");
      const htmlOut = NodePath.join(dir.path, "same-token-cover-3x4.html");
      const renderedCover = await renderStyleKitCoverPng({
        kit: engravingKit,
        title: "孙立人·仁安羌大捷",
        subtitle: "千余官兵力破日军师团",
        ratio: "3:4",
        outputPngPath: pngPath,
        outputHtmlPath: htmlOut,
      });
      expect(renderedCover.width).toBe(900);
      expect(renderedCover.height).toBe(1200);
      const bytes = await NodeFSP.readFile(pngPath);
      expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
      expect(await NodeFSP.readFile(htmlOut, "utf8")).toContain('data-ratio="3:4"');
    }
  });
});
