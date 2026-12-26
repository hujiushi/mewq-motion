// @effect-diagnostics nodeBuiltinImport:off -- Versions are tested in isolated filesystem fixtures.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import {
  compileMotionPersonalTemplate,
  inspectMotionPersonalTemplate,
  listMotionPersonalTemplates,
  setMotionPersonalTemplateDefault,
  materializeMotionPersonalTemplate,
  motionPersonalTemplateMediaPath,
  readMotionPersonalTemplate,
  readMotionPersonalTemplateRequest,
  saveMotionPersonalTemplate,
} from "./MotionPersonalTemplates.ts";

const candidate = {
  name: "Field notes",
  description: "A quiet opening and a closer look.",
  instructions: "Use a single subject throughout.",
  skill: "Check dates and locations in the source notes.",
  ratio: "16:9",
  colors: { background: "#100d0b", foreground: "#fff4de", accent: "#eab76f" },
  fields: [{ id: "subject", label: "Subject", example: "Tidal pools" }],
  scenes: [
    {
      id: "opening",
      title: "{{subject}}",
      caption: "Lay out the question.",
      seconds: 1,
      component: "title",
      motion: "rise",
    },
  ],
  materials: [],
  coverPrompt: "One motif with generous space around it.",
  copyRules: "Start with the question. Write one short line.",
  evidence: [
    {
      sample: 1,
      observation: "A dark background holds a centered opening title.",
      rule: "Center the title over a dark field.",
    },
    {
      sample: 2,
      observation: "The caption is smaller and aligned beneath the title.",
      rule: "Use a smaller, centered caption.",
    },
  ],
  alternate: { subjectField: "subject", values: { subject: "Moon phases" } },
} as const;

const requestId = "fea37885-8f16-4e98-b2a0-43c078f953a5";
const optimizeRequestId = "60556179-264c-4007-be91-f4c0e92c587c";

const touchSmokeOutputs = async (project: string) => {
  await NodeFSP.writeFile(NodePath.join(project, "sample.mp4"), "video");
  await NodeFSP.writeFile(NodePath.join(project, "cover.jpg"), "image");
  await NodeFSP.writeFile(NodePath.join(project, "mewq-gsap.min.js"), "script");
};

it("compiles editable text and escapes user-controlled markup", () => {
  const { html, storyboard } = compileMotionPersonalTemplate(candidate, {
    subject: "<script src=example.com></script>",
  });
  expect(storyboard).toEqual([
    {
      id: "opening",
      title: "<script src=example.com></script>",
      caption: "Lay out the question.",
      startSeconds: 0,
      endSeconds: 1,
    },
  ]);
  expect(html).toContain("&lt;script src=example.com&gt;");
  expect(html).not.toContain("<script src=example.com>");
  expect(() =>
    compileMotionPersonalTemplate({
      ...candidate,
      scenes: [{ ...candidate.scenes[0], title: "{{unknown}}" }],
    }),
  ).toThrow(/unknown editable field/i);
});

it("keeps the archival design while changing the illustrated motif for a new subject", () => {
  const archive = {
    ...candidate,
    treatment: "archive-engraving",
    scenes: [{ ...candidate.scenes[0], motif: "ridge", motion: "impact" }],
    alternate: {
      subjectField: "subject",
      values: { subject: "Moon phases" },
      motifs: { opening: "river" },
    },
  };
  const original = compileMotionPersonalTemplate(archive);
  const alternate = compileMotionPersonalTemplate(archive, archive.alternate.values);
  expect(original.html).toContain('class="archive-landscape archive-landscape-ridge"');
  expect(alternate.html).toContain('class="archive-landscape archive-landscape-river"');
  expect(alternate.html).toContain('class="archive-caption"');
  expect(alternate.html).toContain('class="archive-flash"');
  expect(alternate.html).toContain('data-mewq-art-slot="opening"');
  expect(compileMotionPersonalTemplate(archive, { subject: "  MOON phases  " }).html)
    .toContain('class="archive-landscape archive-landscape-river"');
  expect(alternate.storyboard[0]?.title).toBe("Moon phases");
  expect(() =>
    compileMotionPersonalTemplate({
      ...archive,
      alternate: { ...archive.alternate, motifs: { unrelated: "route" } },
    }),
  ).toThrow(/unknown scene/i);
});

it("only publishes successful smoke renders and keeps prior versions immutable", async () => {
  await using root = await NodeFSP.mkdtempDisposable(
    NodePath.join(NodeOS.tmpdir(), "mewq-template-"),
  );
  const source = { label: "Reference.mp4", durationSeconds: 12, width: 1920, height: 1080 };
  const sheetPath = NodePath.join(root.path, "source-sheet.jpg");
  await NodeFSP.writeFile(sheetPath, "contact sheet");
  const request = { requestId, reference: { source, sampleTimes: [0, 6] }, sheetPath };
  await expect(
    saveMotionPersonalTemplate(root.path, request, candidate, async () => {
      throw new Error("render failed");
    }),
  ).rejects.toThrow("render failed");
  expect(await listMotionPersonalTemplates(root.path)).toEqual([]);
  await expect(
    saveMotionPersonalTemplate(
      root.path,
      request,
      {
        ...candidate,
        evidence: [{ ...candidate.evidence[0], sample: 3 }, candidate.evidence[1]],
      },
      touchSmokeOutputs,
    ),
  ).rejects.toThrow(/sample/i);
  await expect(
    saveMotionPersonalTemplate(
      root.path,
      request,
      {
        ...candidate,
        alternate: { subjectField: "subject", values: { subject: "Tidal pools " } },
      },
      touchSmokeOutputs,
    ),
  ).rejects.toThrow(/different subject/i);
  const renderTitles: string[] = [];
  await expect(
    saveMotionPersonalTemplate(root.path, request, candidate, async (dir, compiled) => {
      renderTitles.push(compiled.storyboard[0]!.title);
      if (renderTitles.length === 2) throw new Error("alternate render failed");
      await touchSmokeOutputs(dir);
    }),
  ).rejects.toThrow(/alternate render failed/i);
  expect(renderTitles).toEqual(["Tidal pools", "Moon phases"]);
  expect(await listMotionPersonalTemplates(root.path)).toEqual([]);
  const initial = await saveMotionPersonalTemplate(
    root.path,
    request,
    candidate,
    touchSmokeOutputs,
  );
  expect(initial.validation).toEqual({
    reference: request.reference,
    evidence: candidate.evidence,
    alternateSubject: "Moon phases",
  });
  expect(await motionPersonalTemplateMediaPath(root.path, initial.ref, "alternate")).toMatch(
    /alternate\.mp4$/,
  );
  const storedSheet = await motionPersonalTemplateMediaPath(root.path, initial.ref, "reference");
  expect(await NodeFSP.readFile(storedSheet!, "utf8")).toBe("contact sheet");
  const inspection = await inspectMotionPersonalTemplate(root.path, "template-proof", initial.ref);
  expect(inspection.reference).toEqual(request.reference);
  expect(Buffer.from(inspection.screenshot.data, "base64").toString("utf8")).toBe("contact sheet");
  await expect(
    readMotionPersonalTemplateRequest(root.path, "template-proof", inspection.requestId),
  ).resolves.toMatchObject({ reference: request.reference, base: initial.ref });
  await expect(
    readMotionPersonalTemplateRequest(root.path, "different-thread", inspection.requestId),
  ).rejects.toThrow(/inspect the source/i);
  const optimize = { ...request, requestId: optimizeRequestId, base: initial.ref };
  await expect(
    saveMotionPersonalTemplate(root.path, optimize, candidate, async (dir, compiled) => {
      if (compiled.storyboard[0]?.title === "Moon phases") throw new Error("variant unavailable");
      await touchSmokeOutputs(dir);
    }),
  ).rejects.toThrow(/variant unavailable/i);
  expect(await listMotionPersonalTemplates(root.path)).toEqual([{ ...initial, isDefault: true }]);
  const next = await saveMotionPersonalTemplate(
    root.path,
    optimize,
    { ...candidate, name: "Field notes revised" },
    touchSmokeOutputs,
  );
  expect(next.ref).toEqual({ id: initial.ref.id, version: 2 });
  expect(await listMotionPersonalTemplates(root.path)).toEqual([
    { ...next, isDefault: true },
    { ...initial, isDefault: false },
  ]);
  expect(await setMotionPersonalTemplateDefault(root.path, initial.ref)).toEqual([
    { ...next, isDefault: false },
    { ...initial, isDefault: true },
  ]);
  expect((await readMotionPersonalTemplate(root.path, initial.ref)).candidate.name).toBe(
    "Field notes",
  );
  expect(
    await saveMotionPersonalTemplate(root.path, request, candidate, touchSmokeOutputs),
  ).toEqual(initial);
  const historicalRequest = {
    ...request,
    requestId: "747ca687-6908-4c48-a465-3cf431b72ae8",
    base: initial.ref,
  };
  const restored = await saveMotionPersonalTemplate(
    root.path,
    historicalRequest,
    { ...candidate, name: "Field notes from version one" },
    touchSmokeOutputs,
  );
  expect(restored.ref).toEqual({ id: initial.ref.id, version: 3 });
  expect((await readMotionPersonalTemplate(root.path, restored.ref)).base).toEqual(initial.ref);
  expect((await readMotionPersonalTemplate(root.path, next.ref)).candidate.name).toBe(
    "Field notes revised",
  );
  expect((await listMotionPersonalTemplates(root.path))[0]).toEqual({
    ...restored,
    isDefault: true,
  });
  expect(
    await saveMotionPersonalTemplate(root.path, historicalRequest, candidate, async () => {
      throw new Error("already saved");
    }),
  ).toEqual(restored);
  const project = NodePath.join(root.path, "project");
  await NodeFSP.mkdir(project);
  const starter = await materializeMotionPersonalTemplate(root.path, project, initial.ref, {
    subject: "Moon",
  });
  expect(
    await NodeFSP.readFile(NodePath.join(project, starter.directory, "index.html"), "utf8"),
  ).toContain(">Moon<");
  expect(
    (await readMotionPersonalTemplate(root.path, initial.ref)).candidate.scenes[0]?.title,
  ).toBe("{{subject}}");
});
