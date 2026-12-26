import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { randomUUID } from "../../lib/utils";
import "../../index.css";
import { MewqReference } from "./MewqReference";
import { plan } from "./motionReference";

vi.mock(import("./motionReference"), { spy: true });

it("keeps the model visible and applies the selected method to every action", async () => {
  const generate = vi.fn();
  await using screen = await render(
    <MewqReference send={vi.fn()} onGenerate={generate} modelSlot={<span>Model picker</span>} />,
  );
  await userEvent.upload(
    screen.getByLabelText("Reference source"),
    new File(["\x60\x60\x60videomd-timeline\n#01 0-1 | lake\n\x60\x60\x60"], "timeline.md"),
  );
  await screen.getByLabelText("New subject and creative direction").fill("Forest");
  await expect.element(screen.getByText("Model picker")).toBeVisible();
  const settings = screen.getByText(/Method and reference settings/);
  await expect.element(screen.getByLabelText("Animate with code")).not.toBeVisible();
  const button = screen.getByRole("button", { name: "Generate my version" });
  await button.click();
  expect(generate).toHaveBeenCalledTimes(1);
  const lastRoute = () => vi.mocked(plan).mock.calls.at(-1)?.at(4);
  expect(lastRoute()).toBe("auto");
  await settings.click();
  await screen.getByLabelText("Animate with code").click();
  await button.click();
  expect(lastRoute()).toBe("code");
  await screen.getByText("More actions").click();
  await screen.getByLabelText("Edit existing media").click();
  await screen.getByRole("button", { name: "Add plan to Agent draft" }).click();
  expect(lastRoute()).toBe("edit");
  await screen.getByLabelText("Generate new footage").click();
  await settings.click();
  await screen.getByRole("button", { name: "Draft personal template request" }).click();
  expect(lastRoute()).toBe("generative");
});

it("generates directly with only the selected qualities and explicitly chosen media", async () => {
  const send = vi.fn();
  const onGenerate = vi.fn();
  await using screen = await render(<MewqReference send={send} onGenerate={onGenerate} />);
  await userEvent.upload(
    screen.getByLabelText("Reference source"),
    new File(["\x60\x60\x60videomd-timeline\n#01 0-1 | seen lake\n\x60\x60\x60"], "timeline.md"),
  );
  const generate = screen.getByRole("button", { name: "Generate my version" });
  await expect.element(generate).toBeDisabled();
  await screen.getByLabelText("New subject and creative direction").fill("Forest");
  await screen.getByRole("button", { name: "Style only" }).click();
  await expect.element(screen.getByLabelText("Editing rhythm")).not.toBeChecked();
  const photo = new File(["media"], "forest.jpg", { type: "image/jpeg" });
  await userEvent.upload(screen.getByLabelText("Add your media (optional)"), photo);
  await generate.click();
  expect(onGenerate).toHaveBeenCalledWith(expect.stringContaining("color, captions"), [photo]);
  expect(send).not.toHaveBeenCalled();
});

it("imports a timeline and sends only the edited selection to either draft", async () => {
  const send = vi.fn();
  await using screen = await render(<MewqReference send={send} />);
  await userEvent.upload(
    screen.getByLabelText("Reference source"),
    new File(
      ["\x60\x60\x60videomd-timeline\n#01 0-1 | seen lake\n#02 1-3 | camera pan\n\x60\x60\x60"],
      "timeline.md",
    ),
  );
  const plan = screen.getByRole("button", { name: "Add plan to Agent draft" });
  await expect.element(plan).toBeDisabled();
  await screen.getByLabelText("New subject and creative direction").fill("Forest");
  await screen.getByLabelText("Shot notes 2").fill("Track the birds");
  await screen.getByRole("checkbox", { name: "#1" }).click();
  await plan.click();
  expect(send).toHaveBeenCalledWith(expect.stringContaining('[[1,3,"Track the birds"]]'));
  await screen.getByText("More actions").click();
  await screen.getByRole("button", { name: "Draft personal template request" }).click();
  expect(send).toHaveBeenLastCalledWith(
    expect.stringContaining("mewq_motion_save_personal_template"),
  );
});

it("restores a local MP4 across remounts and releases it when cleared", async () => {
  const response = await fetch("/mewq-samples/science-explainer.mp4");
  expect(response.ok).toBe(true);
  const video = new File([await response.blob()], "demo.mp4", { type: "video/mp4" });
  const draft = <MewqReference draftKey="mp4-test" send={vi.fn()} />;
  let count = 0;
  {
    await using screen = await render(draft);
    await userEvent.upload(screen.getByLabelText("Reference source"), video);
    await expect.element(screen.getByText("Review shots and notes")).toBeVisible();
    await screen.getByLabelText("New subject and creative direction").fill("Water");
    const player = screen.container.querySelector("video")!;
    const shots = () => screen.container.querySelectorAll("button[aria-pressed] img").length;
    count = shots();
    const split = screen.getByRole("button", { name: "Split at playhead" });
    await expect.element(split).toBeDisabled();
    player.currentTime = 0.4;
    await expect.element(split).toBeEnabled();
    await split.click();
    expect(shots()).toBe(count + 1);
    await screen.getByText("Review shots and notes").click();
    await screen.getByRole("button", { name: "Merge with next shot" }).first().click();
    expect(shots()).toBe(count);
    await screen.getByRole("button", { name: "Undo" }).click();
    expect(shots()).toBe(count + 1);
    expect((screen.getByLabelText("Shot notes 2").element() as HTMLTextAreaElement).value).toMatch(
      /^#[0-9a-f]{6}$/,
    );
    await screen.getByRole("checkbox", { name: "#2", exact: true }).click();
    await expect
      .element(screen.getByRole("button", { name: "Merge with next shot" }).first())
      .toBeDisabled();
    await screen.getByLabelText("Shot notes 2").fill("Hold the frame");
  }
  {
    await using screen = await render(draft);
    await expect.element(screen.getByText("demo.mp4")).toBeVisible();
    expect(screen.container.querySelectorAll("button[aria-pressed] img")).toHaveLength(count + 1);
    await expect
      .element(screen.getByLabelText("New subject and creative direction"))
      .toHaveValue("Water");
    await expect.element(screen.getByText("Review shots and notes")).toBeVisible();
    await vi.waitFor(() =>
      expect(screen.container.querySelector("video")?.readyState).toBeGreaterThan(0),
    );
    await screen.getByText("Review shots and notes").click();
    await expect.element(screen.getByLabelText("Shot notes 2")).toHaveValue("Hold the frame");
    await screen.getByRole("button", { name: "Clear", exact: true }).click();
  }
  await using screen = await render(draft);
  await expect.element(screen.getByText("demo.mp4")).not.toBeInTheDocument();
});

it("keeps oversized videos local and sends selected JPEGs only on request", async () => {
  const onGenerate = vi.fn();
  const response = await fetch("/mewq-samples/science-explainer.mp4");
  const source = new File([await response.blob()], "large.mp4", { type: "video/mp4" });
  await using screen = await render(
    <MewqReference send={vi.fn()} onGenerate={onGenerate} maxBytes={32768} />,
  );
  await userEvent.upload(screen.getByLabelText("Reference source"), source);
  await screen.getByLabelText("New subject and creative direction").fill("Orbit");
  const generate = screen.getByRole("button", { name: "Generate my version" });
  await generate.click();
  expect(onGenerate).toHaveBeenCalledWith(expect.stringContaining("Orbit"), []);
  await screen.getByLabelText("Include up to four selected frames for visual analysis").click();
  await generate.click();
  const files: File[] = onGenerate.mock.calls[1]![1];
  expect(files.length).toBeGreaterThan(0);
  expect(files.length).toBeLessThanOrEqual(4);
  expect(files.every((file) => file.type === "image/jpeg" && file.size < 32768)).toBe(true);
});

it("uses local analysis by default without invoking rea-video, and runs rea-video only when opted in", async () => {
  const generate = vi.fn();
  const motionSurvey = vi.fn().mockResolvedValue("missing");
  const response = await fetch("/mewq-samples/science-explainer.mp4");
  const realVideo = new File([await response.blob()], "demo.mp4", { type: "video/mp4" });
  vi.stubGlobal("desktopBridge", { motionSurvey });
  try {
    await using screen = await render(<MewqReference send={vi.fn()} onGenerate={generate} />);
    await userEvent.upload(screen.getByLabelText("Reference source"), realVideo);
    await expect.element(screen.getByText("Review shots and notes")).toBeVisible();
    expect(motionSurvey).not.toHaveBeenCalled();
    await expect
      .element(screen.getByText("Install rea-video or use local shot selection."))
      .not.toBeInTheDocument();
    await screen.getByLabelText("New subject and creative direction").fill("Orbit");
    const submit = screen.getByRole("button", { name: "Generate my version" });
    await expect.element(submit).toBeEnabled();
    await submit.click();
    expect(generate).toHaveBeenCalledTimes(1);

    motionSurvey.mockResolvedValueOnce({ duration: 7.5, times: [0, 3.2], images: [btoa("jpeg")] });
    await screen.getByText("Optional local rea-video breakdown").click();
    await screen.getByLabelText("Use local rea-video analyzer").click();
    await expect.element(screen.getByText("Preview shared frames")).toBeVisible();
    expect(motionSurvey).toHaveBeenCalledTimes(1);
    await submit.click();
    expect(generate).toHaveBeenLastCalledWith(expect.stringContaining("[0,3.2]"), [
      expect.objectContaining({ name: "rea-overview-1.jpg" }),
    ]);
    await screen.getByLabelText("Include the original video for visual analysis").click();
    await submit.click();
    expect(generate.mock.calls[2]![1][1].name).toBe("demo.mp4");
    motionSurvey.mockResolvedValue("missing");
    await userEvent.upload(
      screen.getByLabelText("Reference source"),
      new File(["new"], "new.mp4", { type: "video/mp4" }),
    );
    await expect
      .element(screen.getByText("Install rea-video or use local shot selection."))
      .toBeVisible();
    await expect.element(submit).toBeDisabled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("restores completed analysis without restoring project sharing after navigation", async () => {
  const motionSurvey = vi.fn();
  const motionDeep = vi.fn().mockResolvedValue({
    project: "D:/private/test",
    duration: 2,
    shots: [{ start: 0, end: 2 }],
    warnings: [],
    preview: true,
    times: [0],
    images: [btoa("frame")],
  });
  vi.stubGlobal("desktopBridge", { motionSurvey, motionDeep });
  const draft = (
    <MewqReference draftKey={randomUUID()} send={vi.fn()} onGenerate={vi.fn()} />
  );
  try {
    {
      await using screen = await render(draft);
      await screen.getByText("Optional local rea-video breakdown").click();
      await screen.getByLabelText("Use local rea-video analyzer").click();
      await screen.getByRole("button", { name: "Detailed", exact: true }).click();
      await userEvent.upload(
        screen.getByLabelText("Reference source"),
        new File(["clip"], "test.mp4", { type: "video/mp4" }),
      );
      await screen.getByRole("button", { name: "Start detailed analysis" }).click();
      await screen.getByLabelText(/Share the local project path/).click();
    }
    await using screen = await render(draft);
    await expect.element(screen.getByRole("button", { name: "Play preview" })).toBeVisible();
    await expect.element(screen.getByLabelText(/Share the local project path/)).not.toBeChecked();
    expect(motionSurvey).not.toHaveBeenCalled();
    expect(motionDeep).toHaveBeenCalledTimes(1);
    await screen.getByRole("button", { name: "Clear", exact: true }).click();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps detailed evidence local until requested and discards stale analysis on replacement", async () => {
  const generate = vi.fn();
  const motionSurvey = vi.fn();
  const result = {
    project: "D:/private/project-1",
    duration: 4,
    shots: [
      { start: 0, end: 1.5 },
      { start: 1.5, end: 4 },
    ],
    beats: [1, 3],
    warnings: ["ocr-unavailable"],
    preview: true,
    score: 0.83,
    times: [0, 2],
    images: [btoa("preview")],
  };
  const pending = Promise.withResolvers<typeof result>();
  const motionDeep = vi
    .fn()
    .mockImplementationOnce((_file, _options, progress) => {
      progress(35);
      return pending.promise;
    })
    .mockResolvedValue({ ...result, project: "D:/private/project-2" });
  const motionDeepCancel = vi.fn().mockResolvedValue(undefined);
  const motionDeepOpen = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("desktopBridge", { motionSurvey, motionDeep, motionDeepCancel, motionDeepOpen });
  try {
    await using screen = await render(<MewqReference send={vi.fn()} onGenerate={generate} />);
    const upload = (name: string) =>
      userEvent.upload(
        screen.getByLabelText("Reference source"),
        new File(["video"], name, { type: "video/mp4" }),
      );
    await screen.getByText("Optional local rea-video breakdown").click();
    await screen.getByLabelText("Use local rea-video analyzer").click();
    await screen.getByRole("button", { name: "Detailed", exact: true }).click();
    await upload("first.mp4");
    await screen.getByLabelText("New subject and creative direction").fill("Orbit");
    const submit = screen.getByRole("button", { name: "Generate my version" });
    const start = screen.getByRole("button", { name: "Start detailed analysis" });
    await expect.element(submit).toBeDisabled();
    expect(motionSurvey).not.toHaveBeenCalled();
    await start.click();
    await expect
      .element(screen.getByRole("progressbar", { name: "Detailed analysis" }))
      .toHaveAttribute("value", "35");
    await upload("second.mp4");
    expect(motionDeepCancel).toHaveBeenCalledTimes(1);
    await screen.getByLabelText("Rebuild a code preview").click();
    await start.click();
    await expect.element(screen.getByText("Text recognition unavailable.")).toBeVisible();
    pending.resolve(result);
    await screen.getByRole("button", { name: "Play preview" }).click();
    expect(motionDeepOpen).toHaveBeenCalledWith("D:/private/project-2", true);
    await submit.click();
    const [message, files] = generate.mock.calls[0]!;
    expect(message).toContain("[1.5,4");
    expect(message).toContain("[1,3]");
    expect(message).not.toContain("private");
    expect(files.map((file: File) => file.name)).toEqual(["rea-overview-1.jpg"]);
    await screen.getByLabelText(/Share the local project path/).click();
    await submit.click();
    expect(generate.mock.calls[1]![0]).toContain("project-2");
    await upload("third.mp4");
    await expect.element(submit).toBeDisabled();
    await start.click();
    await expect.element(screen.getByLabelText(/Share the local project path/)).not.toBeChecked();
  } finally {
    pending.resolve(result);
    vi.unstubAllGlobals();
  }
});
