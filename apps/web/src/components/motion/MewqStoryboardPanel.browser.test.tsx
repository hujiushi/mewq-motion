import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  MOTION_PROTOCOL_VERSION,
  ThreadId,
  type MotionTimelineCommand,
} from "@t3tools/contracts";
import { motionSessionDirectory } from "@t3tools/shared/motionPaths";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, fakeTimers, render } from "../../../test/render";
import { RESIZABLE_WIDTH_PROPERTY } from "../../hooks/useResizableWidth";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import "../../index.css";
import { MewqStoryboardPanel, type MotionEditorMode } from "./MewqStoryboardPanel";
import { createMotionAutosave, recoverMotionEdit } from "./motionAutosave";

const fixture = vi.hoisted(() => ({
  finalized: false,
  editProposalId: undefined as string | undefined,
  timelineId: "main",
  split: false,
  noMaster: false,
  partial: false,
  review: false,
  multimedia: false,
  run: vi.fn(),
}));
vi.mock("../../assets/assetUrls", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../assets/assetUrls")>()),
  useAssetUrls: (_environment: unknown, resources: ReadonlyArray<{ readonly path: string }>) =>
    resources.map(({ path }) =>
      fixture.review || fixture.multimedia
        ? `${import.meta.env.BASE_URL}mewq-samples/historical-engraving-beat.mp4#${path.split("/").at(-1)}`
        : null,
    ),
}));
vi.mock("../../state/use-atom-command", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../state/use-atom-command")>();
  const { motionWorkspaceCommand } = await import("./motionWorkspaceRpc");
  return {
    ...original,
    useAtomCommand: (command: unknown, options: { reportFailure: boolean }) =>
      command === motionWorkspaceCommand
        ? fixture.run
        : original.useAtomCommand(command as never, options),
  };
});
vi.mock("../../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/session")>()),
  useEnvironmentScope: () => true,
}));
vi.mock("./useMotionWorkspace", async () => {
  const { useState } = await import("react");
  return {
    useMotionWorkspace: (_thread: unknown, cwd: string, enabled: boolean) => {
      const [timelineId, setTimelineId] = useState(fixture.timelineId);
      const [finalized, setFinalized] = useState(fixture.finalized);
      const [split, setSplit] = useState(fixture.split);
      const directory = motionSessionDirectory("editor");
      const renderedScenes = ["Opening", "Journey", "Ending"].map((title, index) => ({
        id: title.toLowerCase(),
        title,
        caption: "Original " + title,
        seconds: 2,
        ...(!fixture.noMaster || split || finalized ? { startFrame: index * 60 } : {}),
        rendered: !fixture.partial || index === 1,
        relativePath: directory + "/renders/" + index + ".mp4",
      }));
      const first = renderedScenes[0]!;
      const candidates = split
        ? [
            { ...first, seconds: 1, origin: { sceneId: first.id, inFrame: 0 } },
            {
              ...first,
              id: "opening-right",
              startFrame: 30,
              seconds: 1,
              origin: { sceneId: first.id, inFrame: 30 },
              relativePath: directory + "/renders/right.mp4",
            },
            ...renderedScenes.slice(1),
          ]
        : renderedScenes;
      const data =
        enabled && cwd === "/edit-fixture"
          ? {
              type: "workspace",
              editProposalId: fixture.editProposalId,
              storage: { path: "/edit-fixture", available: true, custom: false },
              manifest: JSON.stringify({
                title: "Timeline fixture",
                source: "published",
                ...(!fixture.noMaster || split || finalized
                  ? { masterPath: directory + "/renders/master.mp4", masterFrames: 180 }
                  : {}),
                scenes: candidates,
                ...(fixture.review && {
                  batch: {
                    id: "review-batch",
                    candidates: [first, renderedScenes[1]!].map((scene) => ({
                      ...scene,
                      relativePath: directory + "/renders/candidate-" + scene.id + ".mp4",
                    })),
                  },
                }),
                workflow: {
                  stage: finalized ? "post" : "create",
                  revisionId: "initial",
                  ...(finalized && { timelineId }),
                },
              }),
            }
          : null;
      return {
        data,
        isPending: false,
        refresh: async () => {
          setTimelineId(fixture.timelineId);
          setFinalized(fixture.finalized);
          setSplit(fixture.split);
        },
      };
    },
  };
});

it("compares a local reference with the rendered master while export is running", async () => {
  fixture.finalized = false;
  fixture.split = false;
  fixture.noMaster = false;
  fixture.multimedia = true;
  fixture.run.mockResolvedValue({ _tag: "Success", value: { type: "delivery", job: null } });
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  try {
    await using screen = await render(
      <div style={{ display: "flex", height: 790 }}>
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("editor-env"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision="fixture"
          protocol={MOTION_PROTOCOL_VERSION}
          creationBusy
          creationProgress={{
            state: "running",
            stage: "export",
            steps: [{ stage: "export", status: "running" }],
          }}
          onAddInstruction={vi.fn()}
        />
      </div>,
    );
    await expect.element(screen.getByText("In progress: Export video")).toBeVisible();
    await screen.getByRole("button", { name: "Compare videos" }).click();
    const dialog = page.getByRole("dialog", { name: "Compare videos" });
    await expect.element(dialog).toBeVisible();
    const sample = await fetch("/mewq-samples/science-explainer.mp4");
    await userEvent.upload(
      dialog.getByLabelText("Choose a local reference"),
      new File([await sample.blob()], "sample.mp4", { type: "video/mp4" }),
    );
    await vi.waitFor(() => {
      const players = dialog.element().querySelectorAll("video");
      expect(players).toHaveLength(2);
      expect([...players].every((video) => video.readyState > 0)).toBe(true);
    });
    const [reference, output] = dialog.element().querySelectorAll("video");
    if (!reference || !output) throw new Error("Missing comparison video");
    output.currentTime = 1;
    await vi.waitFor(() => {
      expect(reference.currentTime).toBeCloseTo(1, 1);
      expect(Math.min(reference.readyState, output.readyState)).toBeGreaterThanOrEqual(2);
    });
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
  } finally {
    fixture.multimedia = false;
    await page.viewport(viewport.width, viewport.height);
  }
});

it("previews completed scenes while the remaining shots are rendering", async () => {
  fixture.finalized = false;
  fixture.split = false;
  fixture.noMaster = true;
  fixture.partial = true;
  fixture.multimedia = true;
  fixture.run.mockResolvedValue({ _tag: "Success", value: { type: "delivery", job: null } });
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  try {
    await using screen = await render(
      <div style={{ display: "flex", height: 790 }}>
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("editor-env"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision="fixture"
          protocol={MOTION_PROTOCOL_VERSION}
          creationBusy
          creationProgress={{
            state: "running",
            stage: "render",
            steps: [
              { stage: "storyboard", status: "completed" },
              { stage: "render", status: "running" },
            ],
          }}
          onAddInstruction={vi.fn()}
        />
      </div>,
    );
    await expect.element(screen.getByText("1 of 3 scenes ready")).toBeVisible();
    await expect.element(screen.getByText("In progress: Video rendering")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Preview Opening" }))
      .not.toBeInTheDocument();
    const preview = screen.getByRole("button", { name: "Preview Journey" });
    await preview.click();
    await expect.element(preview).toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByRole("button", { name: "Approve creation and open editing" }))
      .toBeDisabled();
  } finally {
    fixture.noMaster = false;
    fixture.partial = false;
    fixture.multimedia = false;
  }
});

it("keeps a visible play control while switching review clips and sources", async () => {
  fixture.finalized = false;
  fixture.split = false;
  fixture.noMaster = false;
  fixture.review = true;
  fixture.run.mockResolvedValue({ _tag: "Success", value: { type: "delivery", job: null } });
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  try {
    await using screen = await render(
      <div style={{ display: "flex", height: 790 }}>
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("editor-env"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision="fixture"
          protocol={MOTION_PROTOCOL_VERSION}
          onAddInstruction={vi.fn()}
        />
      </div>,
    );
    const review = screen.getByRole("region", { name: "Review replacements" });
    await expect
      .element(review.getByRole("button", { name: "Play Opening · Replacement" }))
      .toBeVisible();
    const firstVideo = review.getByLabelText("Opening · Replacement", { exact: true }).element();
    using pause = vi.spyOn(firstVideo as HTMLVideoElement, "pause");
    await review.getByRole("button", { name: "Original", exact: true }).nth(1).click();
    await expect
      .element(review.getByRole("button", { name: "Play Journey · Original" }))
      .toBeVisible();
    expect(pause).toHaveBeenCalled();
    await review.getByRole("button", { name: "Replacement", exact: true }).nth(1).click();
    await expect
      .element(review.getByRole("button", { name: "Play Journey · Replacement" }))
      .toBeVisible();
    const video = review.getByLabelText("Journey · Replacement", { exact: true }).element();
    using play = vi.spyOn(video as HTMLVideoElement, "play").mockResolvedValue(undefined);
    await review.getByRole("button", { name: "Play Journey · Replacement" }).click();
    expect(play).toHaveBeenCalledOnce();

    await review.getByRole("button", { name: "Compare same frame" }).click();
    const comparison = review.getByRole("group", { name: "Journey · Same-frame comparison" });
    const original = comparison
      .getByLabelText("Original", { exact: true })
      .element() as HTMLVideoElement;
    const replacement = comparison
      .getByLabelText("Replacement", { exact: true })
      .element() as HTMLVideoElement;
    await expect
      .poll(() => [original.readyState > 0, replacement.readyState > 0])
      .toEqual([true, true]);
    const frameSlider = comparison.getByRole("slider", { name: "Comparison frame" });
    await expect.element(frameSlider).toBeEnabled();
    const expectedFrame = (frameSlider.element() as HTMLInputElement).valueAsNumber + 1;
    await comparison.getByRole("button", { name: "Next frame" }).click();
    await expect
      .poll(() => [original, replacement].map((media) => Math.round(media.currentTime * 30)))
      .toEqual([expectedFrame, expectedFrame]);
    const divider = comparison.getByRole("slider", { name: "Comparison divider" });
    (divider.element() as HTMLInputElement).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(divider).toHaveValue("51");

    await review.getByRole("button", { name: "Original", exact: true }).nth(1).click();
    const resumed = review
      .getByLabelText("Journey · Original", { exact: true })
      .element() as HTMLVideoElement;
    await expect.poll(() => resumed.currentTime).toBeCloseTo(expectedFrame / 30, 3);
  } finally {
    fixture.review = false;
  }
});

it("sends marks on two different scenes as one frame-anchored revision", async () => {
  fixture.finalized = false;
  fixture.split = false;
  fixture.noMaster = false;
  fixture.review = true;
  const marks: Array<Extract<MotionTimelineCommand["action"], { type: "saveReviewMark" }>["mark"]> =
    [];
  const instruct = vi.fn();
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => {
    if (input.action.type === "saveReviewMark") {
      marks.push(input.action.mark);
      return { _tag: "Success", value: { type: "reviewMarks", marks: [...marks] } };
    }
    return { _tag: "Success", value: { type: "delivery", job: null } };
  });
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  try {
    await using screen = await render(
      <div className="flex h-screen w-screen">
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("review-marks"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision="fixture"
          protocol={MOTION_PROTOCOL_VERSION}
          onAddInstruction={instruct}
        />
      </div>,
    );
    const playback = screen.getByRole("slider", { name: "Playback position" });
    const goToFrame = async (frame: number) => {
      const input = playback.element() as HTMLInputElement;
      await act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          String(frame),
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await expect.element(playback).toHaveValue(String(frame));
    };
    const startMark = screen.getByRole("button", { name: "Mark at playhead", exact: true });
    const dialog = page.getByRole("dialog", { name: "Mark at playhead" });
    await goToFrame(15);
    await startMark.click();
    await dialog
      .getByRole("textbox", { name: "What should change at this moment?" })
      .fill("Move the face away from the title.");
    await dialog.getByRole("button", { name: "Select picture area" }).click();
    const region = document.querySelector<HTMLElement>("[data-motion-mark-region]")!;
    const bounds = region.getBoundingClientRect();
    using _regionCapture = vi.spyOn(region, "setPointerCapture").mockImplementation(() => {});
    await act(() => {
      const pointer = { bubbles: true, pointerId: 4, button: 0 };
      for (const [type, factor] of [
        ["pointerdown", 0.25],
        ["pointerup", 0.75],
      ] as const) {
        region.dispatchEvent(
          new PointerEvent(type, {
            ...pointer,
            clientX: bounds.left + bounds.width * factor,
            clientY: bounds.top + bounds.height * factor,
          }),
        );
      }
    });
    await dialog.getByRole("button", { name: "Save review mark" }).click();
    await expect.poll(() => marks.map(({ sceneFrame }) => sceneFrame)).toEqual([15]);
    await expect
      .element(screen.getByRole("button", { name: "Review mark at 00:00.500" }))
      .toBeVisible();
    await goToFrame(75);
    await startMark.click();
    await dialog
      .getByRole("textbox", { name: "What should change at this moment?" })
      .fill("Hold the map longer.");
    await dialog.getByRole("button", { name: "Save review mark" }).click();
    await screen.getByRole("button", { name: "Review mark at 00:00.500" }).click();
    await expect.element(playback).toHaveValue("15");
    await screen.getByRole("button", { name: "Review marks (2)" }).click();
    await page.getByRole("button", { name: "Revise marked scenes" }).click();
    const drawer = page.getByRole("dialog", { name: "Batch scene revisions" });
    await expect.element(drawer.getByText("Move the face away from the title.")).toBeVisible();
    await drawer.getByRole("button", { name: "Continue in chat with 2 scenes" }).click();
    expect(instruct).toHaveBeenCalledExactlyOnceWith(expect.any(String), "revision");
    const [prompt] = instruct.mock.calls[0] as [string];
    const payload = JSON.parse(prompt.slice(prompt.indexOf("\n\n") + 2));
    expect(payload).toMatchObject({
      expectedRevisionId: "initial",
      scenes: [
        {
          sceneId: "opening",
          reviewMarks: [
            {
              sceneFrame: 15,
              text: "Move the face away from the title.",
              region: expect.objectContaining({
                left: expect.closeTo(0.25, 2),
                bottom: expect.closeTo(0.75, 2),
              }),
            },
          ],
        },
        { sceneId: "journey", reviewMarks: [{ sceneFrame: 15, text: "Hold the map longer." }] },
      ],
    });
  } finally {
    fixture.review = false;
  }
});

it("measures the adjusted preview and returns to the source levels in color comparison", async () => {
  fixture.finalized = true;
  fixture.split = false;
  fixture.noMaster = false;
  fixture.multimedia = true;
  fixture.run.mockResolvedValue({ _tag: "Success", value: { type: "saved" } });
  try {
    await using screen = await render(
      <div className="flex h-screen w-screen">
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("color-scopes"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision="fixture"
          protocol={MOTION_PROTOCOL_VERSION}
          mode="grade"
          onAddInstruction={vi.fn()}
        />
      </div>,
    );
    const trigger = screen.getByRole("button", { name: "Color scopes", exact: true });
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    const signal = screen.getByRole("region", { name: "Color scopes" });
    await expect
      .poll(() => screen.container.querySelector("[data-motion-luma-average]") !== null)
      .toBe(true);
    await expect.element(signal.getByText("Luma waveform", { exact: true })).toBeVisible();
    await expect.element(signal.getByText("RGB histogram", { exact: true })).toBeVisible();
    const average = () =>
      Number(
        screen.container
          .querySelector("[data-motion-luma-average]")
          ?.getAttribute("data-motion-luma-average"),
      );
    const original = average();
    await screen.getByRole("spinbutton", { name: "Brightness value" }).fill("40");
    await expect.poll(average).toBeGreaterThan(original + 10);
    await screen.getByRole("button", { name: "View original color" }).click();
    await expect.poll(average).toBeCloseTo(original, 1);
    await trigger.click();
    await expect.element(signal).not.toBeInTheDocument();
  } finally {
    fixture.finalized = false;
    fixture.multimedia = false;
  }
});

it("tracks the host export and waits for cancellation before allowing a retry", async () => {
  fixture.finalized = true;
  fixture.split = false;
  fixture.noMaster = false;
  const id = "test-export-id";
  let started = false;
  let cancelled = false;
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => {
    if (input.action.type === "startExport") started = true;
    if (input.action.type === "cancelExport") cancelled = true;
    const job = cancelled
      ? { id, status: "cancelled" }
      : started
        ? { id, status: "running", progress: { phase: "grading", completed: 42, total: 60 } }
        : null;
    return { _tag: "Success", value: { type: "exportJob", job } };
  });
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await using screen = await render(
    <div className="flex h-screen w-screen">
      <MewqStoryboardPanel
        cwd="/edit-fixture"
        threadRef={scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("editor"))}
        draft={false}
        workspaceRevision={null}
        protocol={MOTION_PROTOCOL_VERSION}
        mode="edit"
        onAddInstruction={vi.fn()}
      />
    </div>,
  );
  await screen.getByRole("button", { name: "Export video" }).click();
  const dialog = page.getByRole("dialog", { name: "Export video" });
  await dialog.getByRole("textbox", { name: "File name" }).fill("Silk Road final");
  await dialog.getByRole("button", { name: "Export MP4" }).click();
  const progress = dialog.getByRole("progressbar", { name: "Rendering color adjustments" });
  await expect.element(progress).toHaveAttribute("value", "42");
  await expect.element(progress).toHaveAttribute("max", "60");
  await dialog.getByRole("button", { name: "Cancel export" }).click();
  await expect.element(dialog.getByText("Export cancelled")).toBeVisible();
  await expect
    .element(dialog.getByRole("textbox", { name: "File name" }))
    .toHaveValue("Silk Road final");
  await expect.element(dialog.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "Video delivery" }).click();
  await page
    .getByRole("dialog", { name: "Video delivery" })
    .getByRole("button", { name: "Export video" })
    .click();
  await expect
    .element(dialog.getByRole("textbox", { name: "File name" }))
    .toHaveValue("Silk Road final");
  await expect.element(dialog.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  fixture.finalized = false;
});

it("grades an untouched clip and keeps folder details behind workbench actions", async () => {
  fixture.finalized = true;
  fixture.split = false;
  fixture.noMaster = false;
  const saves: MotionTimelineCommand["action"][] = [];
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => {
    if (input.action.type === "save") saves.push(input.action);
    return { _tag: "Success", value: { type: "saved" } };
  });

  try {
    await using screen = await render(
      <div className="flex h-screen w-screen">
        <MewqStoryboardPanel
          cwd="/edit-fixture"
          threadRef={scopeThreadRef(EnvironmentId.make("grade-untouched"), ThreadId.make("editor"))}
          draft={false}
          workspaceRevision={null}
          protocol={MOTION_PROTOCOL_VERSION}
          mode="grade"
          onAddInstruction={vi.fn()}
        />
      </div>,
    );
    await expect.element(screen.getByText("Video clip", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByText("/edit-fixture", { exact: true }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Workbench actions" }).click();
    await expect.element(page.getByText("/edit-fixture", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await screen
      .getByRole("spinbutton", { name: "Color temperature value", exact: true })
      .fill("20");
    await screen.getByRole("button", { name: "Save timeline" }).click();
    await vi.waitFor(() => {
      expect(saves.at(-1)).toMatchObject({
        type: "save",
        timeline: { video: [{ grade: { temperature: 0.2 } }] },
      });
    });
    const preview = () =>
      screen.container.querySelector<HTMLImageElement>(
        'button[aria-label="Add HD dehaze to a color track"] img',
      )?.src;
    await vi.waitFor(() => expect(preview()).toMatch(/^data:image\/jpeg/));
    const full = preview();
    await screen.getByRole("slider", { name: "Preset strength" }).fill("50");
    await vi.waitFor(() => {
      expect(preview()).toMatch(/^data:image\/jpeg/);
      expect(preview()).not.toEqual(full);
    });
    await screen.getByRole("button", { name: "Add HD dehaze to a color track" }).click();
    await screen.getByRole("button", { name: "Save timeline" }).click();
    await vi.waitFor(() => {
      expect(saves.at(-1)).toMatchObject({
        timeline: {
          video: [{ grade: { temperature: 0.2 } }],
          adjustments: [{ presetId: "hd-dehaze", grade: { sharpen: 0.09, blacks: -0.085 } }],
        },
      });
    });
    const undo = screen.getByRole("button", { name: "Undo", exact: true });
    const redo = screen.getByRole("button", { name: "Redo", exact: true });
    const track = screen.getByRole("button", { name: "HD dehaze", exact: true });
    await expect.element(redo).toBeDisabled();
    const field = screen.getByRole("textbox", { name: "Editing instructions" });
    await field.fill("test");
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect.element(track).toBeVisible();
    await screen.getByRole("button", { name: "Save timeline" }).click();
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect.element(track).not.toBeInTheDocument();
    await redo.click();
    await expect.element(track).toBeVisible();
    await undo.click();
    await expect.element(track).not.toBeInTheDocument();
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await expect.element(track).toBeVisible();
    await undo.click();
    await screen.getByRole("button", { name: "Add Vivid HD to a color track" }).click();
    await expect.element(redo).toBeDisabled();
    await screen.getByRole("button", { name: "Save timeline" }).click();
    await vi.waitFor(() =>
      expect(saves.at(-1)).toMatchObject({ timeline: { adjustments: [{ presetId: "vivid-hd" }] } }),
    );
  } finally {
    fixture.finalized = false;
  }
});

it("batches rapid edits and bounds the wait during continuous editing", async () => {
  using _timers = fakeTimers();
  const key = "mewq:batch-fixture";
  const save = vi.fn().mockResolvedValue(true);
  const queue = createMotionAutosave(key, save);
  using writes = vi.spyOn(Storage.prototype, "setItem");
  const edit = (sourceVolume: number) => ({
    version: 1 as const,
    video: [],
    audio: [],
    sourceVolume,
  });
  for (let i = 0; i < 100; i++) queue.schedule(edit(i / 100));
  expect(writes.mock.calls.filter(([name]) => name === key)).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1499);
  expect(save).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(save).toHaveBeenCalledExactlyOnceWith(edit(0.99));
  expect(writes.mock.calls.filter(([name]) => name === key)).toHaveLength(1);
  for (let i = 0; i < 8; i++) {
    queue.schedule(edit(i / 10));
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith(edit(0.7));
  expect(queue.getStatus()).toBe("saved");
});

it("recovers edits per conversation and drains a newer change during an active save", async () => {
  const key = "mewq:autosave-fixture";
  const first = { version: 1 as const, video: [], audio: [], sourceVolume: 0.7 };
  const second = { ...first, sourceVolume: 0.8 };
  const another = { ...first, sourceVolume: 0.4 };
  const deferred = Promise.withResolvers<boolean>();
  const save = vi.fn().mockReturnValueOnce(deferred.promise).mockResolvedValue(true);
  const queue = createMotionAutosave(key, save);
  const other = createMotionAutosave(key + "-other", async () => false);
  try {
    queue.schedule(first);
    const pending = queue.flush();
    await Promise.resolve();
    queue.schedule(second);
    other.schedule(another);
    const closing = queue.flush();
    const failure = other.flush();
    expect(recoverMotionEdit(key)).toEqual(second);
    expect(recoverMotionEdit(key + "-other")).toEqual(another);
    deferred.resolve(true);
    expect(await pending).toBe(true);
    expect(await closing).toBe(true);
    expect(save.mock.calls.map(([edit]) => edit)).toEqual([first, second]);
    expect(recoverMotionEdit(key)).toBeNull();
    expect(await failure).toBe(false);
    expect(recoverMotionEdit(key + "-other")).toEqual(another);
  } finally {
    localStorage.removeItem(key);
    localStorage.removeItem(key + "-other");
  }
});

it("resizes the storyboard from its left edge using the upstream pointer handle", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  const key = "mewq:motion-panel-width";
  const previous = localStorage.getItem(key);
  localStorage.removeItem(key);
  try {
    await using screen = await render(
      <div style={{ display: "flex", width: 1250, height: 600 }}>
        <div style={{ flex: 1 }} />
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("motion-test"))}
          cwd="/workspace"
          draft={true}
          workspaceRevision={null}
          onAddInstruction={() => undefined}
        />
      </div>,
    );
    const handle = screen.container.querySelector<HTMLElement>('[role="separator"]');
    expect(handle).not.toBeNull();
    if (!handle || !handle.parentElement) throw new Error("Missing storyboard divider.");
    const host = handle.parentElement;
    const before = host.getBoundingClientRect().width;
    expect(before).toBeGreaterThan(0);
    using _capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => {});
    const pointer = { bubbles: true, pointerId: 1, button: 0 };
    await act(() => {
      handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 600 }));
      handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: 540 }));
    });
    expect(host.style.getPropertyValue(RESIZABLE_WIDTH_PROPERTY)).toBe(`${before + 60}px`);
    expect(host.getBoundingClientRect().width).toBe(before + 60);
    expect(localStorage.getItem(key)).toBe(String(before + 60));
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});

it("splits a rendered creation without a master and asks Agent to revise only the new segment", async () => {
  fixture.finalized = false;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  fixture.noMaster = true;
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => {
    if (input.action.type === "splitCreationScene") {
      fixture.split = true;
      return { _tag: "Success", value: { type: "creationSplit", sceneId: "opening-right" } };
    }
    return { _tag: "Success", value: { type: "saved" } };
  });
  const instruction = vi.fn();
  try {
    await using screen = await render(
      <div style={{ display: "flex", width: 1250, height: 790 }}>
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision={null}
          protocol={MOTION_PROTOCOL_VERSION}
          onAddInstruction={instruction}
        />
      </div>,
    );
    await expect
      .element(screen.getByRole("button", { name: "Approve creation and open editing" }))
      .toBeEnabled();
    const head = screen
      .getByRole("slider", { name: "Playback position" })
      .element() as HTMLInputElement;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(head, "30");
      head.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await screen.getByRole("button", { name: "Split at playhead" }).click();
    expect(fixture.run).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          action: expect.objectContaining({
            type: "splitCreationScene",
            sceneId: "opening",
            frame: 30,
          }),
        }),
      }),
    );
    const right = screen.container.querySelector('[data-motion-clip="scene-1-opening-right"]');
    expect(right?.getAttribute("aria-pressed")).toBe("true");
    await screen
      .getByRole("textbox", { name: "Instructions for this scene" })
      .fill("Show a new map.");
    await screen.getByRole("button", { name: "Regenerate scene with Agent" }).click();
    expect(instruction).toHaveBeenCalledWith(
      expect.stringContaining('"sceneId": "opening-right"'),
      "revision",
    );
    expect(instruction.mock.calls[0]?.[0]).toContain('"sourceInFrame": 30');
    expect(instruction.mock.calls[0]?.[0]).toContain("Show a new map.");
  } finally {
    fixture.noMaster = false;
    fixture.split = false;
  }
});

it("keeps the playhead while switching modes and queues the selected scene range as one batch", async () => {
  const instruction = vi.fn();
  fixture.finalized = false;
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => {
    if (input.action.type === "finalizeCreation") {
      fixture.finalized = true;
      return {
        _tag: "Success",
        value: {
          type: "workflow",
          workflow: { stage: "post", revisionId: "initial", timelineId: "main" },
        },
      };
    }
    if (input.action.type === "startExport") {
      return {
        _tag: "Success",
        value: {
          type: "exportJob",
          job: {
            id: "first-export",
            status: "completed",
            relativePath: ".mewq-motion/exports/Timeline fixture.mp4",
            filePath: "/edit-fixture/Timeline fixture.mp4",
            fileName: "Timeline fixture.mp4",
            bytes: 120,
          },
        },
      };
    }
    return { _tag: "Success", value: { type: "saved" } };
  });
  function Workbench() {
    const [mode, setMode] = useState<MotionEditorMode>("create");
    return (
      <div style={{ display: "flex", width: 1250, height: 790 }}>
        <MewqStoryboardPanel
          threadRef={scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("editor"))}
          cwd="/edit-fixture"
          draft={false}
          workspaceRevision={null}
          protocol={MOTION_PROTOCOL_VERSION}
          mode={mode}
          onMode={setMode}
          onAddInstruction={instruction}
        />
      </div>
    );
  }
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _restoreViewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await using screen = await render(<Workbench />);
  const opening = screen.container.querySelector<HTMLButtonElement>(
    '[data-motion-clip="scene-0-opening"]',
  )!;
  const ending = screen.container.querySelector<HTMLButtonElement>(
    '[data-motion-clip="scene-2-ending"]',
  )!;
  await act(() => {
    opening.click();
    ending.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  });
  expect(screen.container.querySelectorAll('[data-motion-clip][aria-pressed="true"]')).toHaveLength(
    3,
  );
  await act(() => ending.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
  expect(ending.getAttribute("aria-pressed")).toBe("false");
  const previousSettings = getClientSettings();
  try {
    await act(() =>
      __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, motionToggleSelection: "alt" }),
    );
    await act(() => ending.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true })));
    expect(ending.getAttribute("aria-pressed")).toBe("true");
  } finally {
    await act(() => __setClientSettingsForTests(previousSettings));
  }
  const scroll = screen.container.querySelector<HTMLElement>("[data-motion-timeline-scroll]")!;
  const canvas = scroll.firstElementChild as HTMLElement;
  const right = scroll.getBoundingClientRect().right;
  await act(() =>
    scroll.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: right - 30,
        deltaY: -220,
      }),
    ),
  );
  expect(canvas.offsetWidth).toBeGreaterThan(scroll.clientWidth);
  expect(scroll.scrollLeft).toBeGreaterThan(1);
  await act(() =>
    scroll.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: right - 30,
        deltaY: 220,
      }),
    ),
  );
  expect(canvas.offsetWidth).toBe(scroll.clientWidth);
  const lane = screen.container.querySelector<HTMLElement>('[data-motion-lane="video"]')!;
  const bounds = lane.getBoundingClientRect();
  const pointer = { bubbles: true, pointerId: 1, button: 0 };
  using _capture = vi.spyOn(canvas, "setPointerCapture").mockImplementation(() => {});
  await act(() => {
    lane.dispatchEvent(
      new PointerEvent("pointerdown", {
        ...pointer,
        clientX: bounds.right - 1,
        clientY: bounds.top + 5,
      }),
    );
    canvas.dispatchEvent(
      new PointerEvent("pointermove", {
        ...pointer,
        clientX: bounds.left + 1,
        clientY: bounds.bottom - 5,
      }),
    );
    canvas.dispatchEvent(
      new PointerEvent("pointerup", {
        ...pointer,
        clientX: bounds.left + 1,
        clientY: bounds.bottom - 5,
      }),
    );
  });
  expect(screen.container.querySelectorAll('[data-motion-clip][aria-pressed="true"]')).toHaveLength(
    3,
  );
  await expect.element(screen.getByRole("button", { name: "3 clips selected" })).toBeVisible();
  const selectedStroke = getComputedStyle(opening, "::after");
  expect(selectedStroke.borderTopWidth).toBe("2px");
  await screen.getByRole("button", { name: "3 clips selected" }).click();
  await expect.element(page.getByRole("list", { name: "Selected clips" })).toBeVisible();
  await expect
    .element(
      page.getByRole("list", { name: "Selected clips" }).getByText("Journey", { exact: true }),
    )
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "Revise 3 scenes with Agent" }).click();
  const drawer = page.getByRole("dialog", { name: "Batch scene revisions" });
  await drawer.getByText("Journey", { exact: true }).click();
  await drawer.getByRole("textbox", { name: "Scene title" }).fill("A revised journey");
  await drawer
    .getByRole("textbox", { name: "Instructions for this scene" })
    .fill("Keep the original colors.");
  await drawer.getByRole("spinbutton", { name: "Target duration (s)" }).fill("2.5");
  await drawer.getByRole("button", { name: "Continue in chat with 3 scenes" }).click();
  expect(instruction).toHaveBeenCalledTimes(1);
  expect(instruction.mock.calls[0]?.[0]).toContain('"caption": "Original Journey"');
  expect(instruction.mock.calls[0]?.[0]).toContain("Keep the original colors.");
  expect(instruction.mock.calls[0]?.[0]).toContain('"title": "A revised journey"');
  expect(instruction.mock.calls[0]?.[0]).toContain('"seconds": 2.5');
  await expect.element(screen.getByRole("button", { name: "Edit video" })).toBeDisabled();
  await screen.getByRole("button", { name: "Approve and export MP4" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export video" });
  await expect.element(exportDialog).toBeVisible();
  await exportDialog.getByRole("button", { name: "Export MP4", exact: true }).click();
  await expect.element(exportDialog.getByText("Export complete", { exact: true })).toBeVisible();
  expect(fixture.run).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        action: expect.objectContaining({
          type: "startExport",
          timeline: expect.objectContaining({
            video: [expect.objectContaining({ id: "master" })],
          }),
        }),
      }),
    }),
    undefined,
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("0");
  expect(
    screen.container.querySelectorAll('[data-motion-lane="video"] [data-motion-clip]'),
  ).toHaveLength(1);
  expect(screen.container.querySelector('[data-motion-clip="master"]')).not.toBeNull();
  await screen.getByRole("spinbutton", { name: "Trim in" }).fill("1");
  await screen.getByRole("button", { name: "Journey", exact: true }).click();
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("0");
  const initialRuler = screen.container.querySelector("[data-motion-playhead]")!.parentElement!;
  const initialBounds = initialRuler.getBoundingClientRect();
  using _initialRulerCapture = vi
    .spyOn(initialRuler, "setPointerCapture")
    .mockImplementation(() => {});
  await act(() => {
    initialRuler.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: initialBounds.left + (30 * initialBounds.width) / 158,
      }),
    );
  });
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("30");
  await screen.getByRole("button", { name: "Timeline fixture", exact: true }).click();
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("30");
  await screen.getByRole("button", { name: "Journey", exact: true }).click();
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("30");
  await screen.getByRole("button", { name: "Split at playhead" }).click();
  const videoCount = () =>
    screen.container.querySelectorAll('[data-motion-lane="video"] [data-motion-clip]').length;
  await vi.waitFor(() => expect(videoCount()).toBe(2));
  await screen.getByRole("button", { name: "Color grading" }).click();
  await screen.getByRole("button", { name: "Undo", exact: true }).click();
  await vi.waitFor(() => expect(videoCount()).toBe(1));
  await expect.element(screen.getByRole("slider", { name: "Playback position" })).toHaveValue("30");
  await expect
    .element(screen.getByRole("button", { name: "Color grading" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("heading", { name: "Filter presets" })).toBeVisible();
  await expect.element(screen.getByText("Color tracks", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Landscape", exact: true }).click();
  await expect
    .element(screen.getByRole("button", { name: "Add Clear day to a color track", exact: true }))
    .toBeEnabled();
  await screen.getByRole("button", { name: "Portrait", exact: true }).click();
  await screen
    .getByRole("button", { name: "Add Natural skin to a color track", exact: true })
    .click();
  await expect
    .element(screen.getByRole("button", { name: "Natural skin", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect
    .element(screen.getByRole("spinbutton", { name: "Highlights value" }))
    .toHaveValue(-19);
  await screen
    .getByRole("button", { name: "Add Warm portrait to a color track", exact: true })
    .click();
  await expect
    .element(screen.getByRole("spinbutton", { name: "Color temperature value" }))
    .toHaveValue(16);
  await screen.getByRole("button", { name: "Add custom color track", exact: true }).first().click();
  expect(screen.container.querySelectorAll('[data-motion-lane="adjustment"]')).toHaveLength(3);
  await screen.getByRole("button", { name: "Red curve", exact: true }).click();
  await screen.getByRole("button", { name: "Add curve point", exact: true }).click();
  const curvePoint = screen.getByRole("button", { name: "Curve point 2, input 50, output 50" });
  await act(() => {
    curvePoint
      .element()
      .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  });
  await expect
    .element(screen.getByRole("button", { name: "Curve point 2, input 50, output 51" }))
    .toBeVisible();
  const inspector = screen.container.querySelector<HTMLElement>('[data-motion-inspector="grade"]')!;
  const editingTimeline = screen.getByRole("region", { name: "Timeline", exact: true }).element();
  const timelineTop = editingTimeline.getBoundingClientRect().top;
  expect(inspector.scrollHeight).toBeGreaterThan(inspector.clientHeight);
  expect(timelineTop).toBeGreaterThan(inspector.getBoundingClientRect().bottom);
  await act(() => {
    inspector.scrollTop = 160;
  });
  expect(inspector.scrollTop).toBeGreaterThan(0);
  expect(editingTimeline.getBoundingClientRect().top).toBe(timelineTop);
  const temperature = screen.getByRole("group", { name: "Color temperature", exact: true });
  await temperature.getByRole("button", { name: "Add keyframe" }).click();
  await temperature.getByRole("spinbutton", { name: "Color temperature value" }).fill("24");
  await screen.getByRole("button", { name: "Magenta", exact: true }).click();
  await screen.getByRole("spinbutton", { name: "Hue value" }).fill("15");
  await screen.getByRole("button", { name: "View original color" }).click();
  await expect
    .element(screen.getByRole("button", { name: "View original color" }))
    .toHaveAttribute("aria-pressed", "true");
  await screen.getByRole("button", { name: "Save timeline" }).click();
  expect(fixture.run).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        action: expect.objectContaining({
          type: "save",
          timeline: expect.objectContaining({
            adjustments: [
              expect.objectContaining({ presetId: "natural-skin" }),
              expect.objectContaining({ presetId: "warm-portrait" }),
              expect.objectContaining({
                grade: expect.objectContaining({
                  "magenta.hue": 0.15,
                  hueRange: "local",
                  curves: {
                    r: [
                      { x: 0, y: 0 },
                      { x: 0.5, y: 0.51 },
                      { x: 1, y: 1 },
                    ],
                  },
                  keyframes: { temperature: [{ frame: 0, value: 0.24 }] },
                }),
              }),
            ],
          }),
        }),
      }),
    }),
  );
  const adjustmentLane = screen.container.querySelectorAll<HTMLElement>(
    '[data-motion-lane="adjustment"]',
  )[2]!;
  const adjustment = adjustmentLane.querySelector<HTMLButtonElement>("[data-motion-clip]")!;
  const range = 150 + Math.ceil(150 * 0.05);
  const drag = async (target: HTMLElement, frames: number) => {
    using _capture = vi.spyOn(target, "setPointerCapture").mockImplementation(() => {});
    const clientX = target.getBoundingClientRect().left + 2;
    const delta = (frames * adjustmentLane.getBoundingClientRect().width) / range;
    await act(() => {
      const pointer = { bubbles: true, pointerId: 4, button: 0 };
      target.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX }));
      target.dispatchEvent(
        new PointerEvent("pointermove", { ...pointer, clientX: clientX + delta }),
      );
      target.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: clientX + delta }));
    });
  };
  await drag(adjustment, 30);
  const playhead = screen.container.querySelector<HTMLButtonElement>("[data-motion-playhead]")!;
  const ruler = playhead.parentElement!;
  const rulerBounds = ruler.getBoundingClientRect();
  using _scrubCapture = vi.spyOn(ruler, "setPointerCapture").mockImplementation(() => {});
  await act(() => {
    ruler.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: rulerBounds.left + (105 * rulerBounds.width) / range,
      }),
    );
  });
  await expect.element(screen.getByRole("button", { name: "Playhead at 00:03:15f" })).toBeVisible();
  await drag(
    adjustmentLane.querySelector<HTMLButtonElement>('[aria-label="Trim adjustment end"]')!,
    -15.6,
  );
  await screen.getByRole("button", { name: "Save timeline" }).click();
  expect(fixture.run).toHaveBeenCalledWith(
    expect.objectContaining({
      input: expect.objectContaining({
        action: expect.objectContaining({
          type: "save",
          timeline: expect.objectContaining({
            adjustments: [
              expect.objectContaining({ presetId: "natural-skin", startFrame: 0, endFrame: 150 }),
              expect.objectContaining({ presetId: "warm-portrait", startFrame: 0, endFrame: 150 }),
              expect.objectContaining({ startFrame: 60, endFrame: 105 }),
            ],
          }),
        }),
      }),
    }),
  );
  const reel = screen.container.querySelector<HTMLDivElement>("[data-motion-timeline-scroll]")!;
  await act(() => {
    reel.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -1200,
        clientX: reel.getBoundingClientRect().left + 10,
        bubbles: true,
        cancelable: true,
      }),
    );
    reel.scrollLeft = 0;
  });
  expect(ruler.getAttribute("data-motion-ruler-unit")).toBe("milliseconds");
  expect(ruler.getAttribute("data-motion-minor-step")).toBe("2");
  expect(playhead.getBoundingClientRect().left).toBeGreaterThan(reel.getBoundingClientRect().right);
  await act(() => {
    for (let tap = 0; tap < 2; tap++) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift" }));
    }
  });
  expect(playhead.getBoundingClientRect().left).toBeLessThan(reel.getBoundingClientRect().right);
  await act(() =>
    adjustment.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true })),
  );
  expect(screen.container.querySelectorAll('[data-motion-lane="adjustment"]')).toHaveLength(2);
  await expect
    .element(screen.getByRole("button", { name: "Natural skin", exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Warm portrait", exact: true }))
    .toBeVisible();
  const resize = screen.getByRole("separator", { name: "Resize timeline height" }).element();
  const initialHeight = editingTimeline.getBoundingClientRect().height;
  const preference = localStorage.getItem("mewq:timeline-height");
  try {
    await act(() =>
      resize.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })),
    );
    expect(editingTimeline.getBoundingClientRect().height).toBeCloseTo(initialHeight + 16);
  } finally {
    if (preference === null) localStorage.removeItem("mewq:timeline-height");
    else localStorage.setItem("mewq:timeline-height", preference);
  }
});

it("keeps assistant proposals out of autosave while comparing edits", async () => {
  fixture.finalized = true;
  fixture.run.mockClear();
  using _resetAssistant = {
    [Symbol.dispose]() {
      fixture.editProposalId = undefined;
    },
  };
  const onInstruction = vi.fn();
  const proposal = {
    id: "draft-cut",
    summary: "Shorten opening",
    baseTimelineId: "main",
    timeline: {
      version: 1,
      id: "main",
      sourceVolume: 1,
      audio: [],
      video: [{ id: "short", sceneId: "opening", inFrame: 0, outFrame: 30 }],
    },
  };
  fixture.run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => ({
    _tag: "Success",
    value:
      input.action.type === "readEditProposal"
        ? { type: "editProposal", proposal }
        : input.action.type === "applyEditProposal"
          ? { type: "editProposal", applied: { ...proposal.timeline, id: "next" } }
          : { type: "editProposal" },
  }));
  const panel = () => (
    <div className="flex h-screen w-screen">
      <MewqStoryboardPanel
        cwd="/edit-fixture"
        threadRef={scopeThreadRef(EnvironmentId.make("assistant-env"), ThreadId.make("editor"))}
        draft={false}
        workspaceRevision={null}
        protocol={MOTION_PROTOCOL_VERSION}
        mode="edit"
        onAddInstruction={onInstruction}
      />
    </div>
  );
  await using screen = await render(panel());
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  const instructions = screen.getByRole("textbox", { name: "Editing instructions" });
  await instructions.fill("Shorten opening");
  for (const [label, analysis] of [
    ["Auto color", "frames"],
    ["Sync to music", "beats"],
    ["Check final cut", "quality"],
  ] as const) {
    await button(label).click();
    await vi.waitFor(() => {
      expect(onInstruction).toHaveBeenLastCalledWith(
        expect.stringContaining(
          `mewq_motion_analyze_edit with the inspected baseToken and mode "${analysis}"`,
        ),
        "revision",
      );
    });
    const [prompt] = onInstruction.mock.lastCall!;
    expect(prompt).not.toContain("Shorten opening");
    expect(JSON.parse(prompt.split("\n")[1])).toMatchObject({
      selectionIds: [expect.any(String)],
      frame: expect.any(Number),
      instruction: label,
    });
    await expect.element(instructions).toHaveValue("Shorten opening");
  }
  await button("Request proposal").click();
  expect(onInstruction).toHaveBeenCalledWith(
    expect.stringMatching(
      /mewq_motion_inspect_edit.*mewq_motion_propose_edit.*\n.*"selectionIds":\[".+?".*"frame":\d+.*Shorten opening/,
    ),
    "revision",
  );
  await button("Refresh proposal").click();
  await button("Preview proposal").click();
  await expect.element(button("Save timeline")).toBeDisabled();
  await button("Compare with current edit").click();
  await expect.element(button("Save timeline")).toBeEnabled();
  await button("Preview proposal").click();
  await button("Discard proposal").click();
  await expect.element(button("Save timeline")).toBeEnabled();
  expect(fixture.run.mock.calls.map(([request]) => request.input.action)).toContainEqual({
    type: "discardEditProposal",
    proposalId: proposal.id,
  });
  expect(fixture.run.mock.calls.some(([request]) => request.input.action.type === "save")).toBe(
    false,
  );
  fixture.editProposalId = proposal.id;
  await screen.rerender(panel());
  await expect.element(button("Apply as new edit")).toBeEnabled();
  expect(
    fixture.run.mock.calls.filter(([request]) => request.input.action.type === "readEditProposal"),
  ).toHaveLength(2);
  fixture.timelineId = "next";
  try {
    await button("Apply as new edit").click();
    await expect.element(button("Return to previous edit")).toBeEnabled();
  } finally {
    fixture.timelineId = "main";
  }
  await button("Return to previous edit").click();
  expect(fixture.run.mock.calls.map(([request]) => request.input.action)).toContainEqual({
    type: "openVersion",
    id: "main",
  });
});
