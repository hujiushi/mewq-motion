import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import "../../index.css";
import { MewqDirectShelf } from "./MewqDirectShelf";
import { MewqReference } from "./MewqReference";
import { MewqLookReply } from "./MewqLookControls";
import { parseLookReply, decodeLooks } from "./motionLooks";

const key = "mewq:motion-looks:v1";
const library = () => decodeLooks(localStorage.getItem(key));
function isolateLibrary() {
  const previous = localStorage.getItem(key);
  localStorage.removeItem(key);
  return {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
}

async function photo() {
  const response = await fetch("/mewq-samples/direct-drive.webp");
  return new File([await response.blob()], "replacement.webp", { type: "image/webp" });
}

it("saves an AI result after reviewing the reference settings and can opt out or remove it", async () => {
  using _library = isolateLibrary();
  const look = {
    name: "Deep sky",
    family: "science",
    accent: "#88ccee",
    background: "#031430",
    pace: "calm",
    typeface: "serif",
    entrance: "rise",
    description: "A dark night with pale blue type.",
  };
  const reply = parseLookReply(
    "Here it is.\n\x60\x60\x60mewq-style\n" + JSON.stringify(look) + "\n\x60\x60\x60",
  )!;
  {
    await using screen = await render(
      <MewqLookReply look={reply.look} snapshot={{ portrait: false, durations: [1, 2] }} />,
    );
    expect(library()).toHaveLength(0);
    await screen.getByRole("button", { name: "Save style" }).click();
    expect(library()).toHaveLength(0);
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    expect(library()[0]).toMatchObject({ portrait: false, durations: [1, 2] });
  }
  {
    await using screen = await render(
      <MewqLookReply look={reply.look} snapshot={{ portrait: true, durations: [4] }} />,
    );
    await screen.getByRole("button", { name: "Save style" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(library()[0]).toMatchObject({ portrait: false, durations: [1, 2] });
  }
  const ask = vi.fn();
  await using screen = await render(<MewqDirectShelf onAsk={ask} />);

  await screen.getByRole("button", { name: "Edit How does sound travel?" }).click();
  const dialog = page.getByRole("dialog");
  const picker = dialog.getByRole("combobox", { name: "Visual style" });
  await expect.element(picker).toHaveValue("auto");
  await userEvent.selectOptions(picker, "original");
  await expect
    .element(dialog.getByRole("button", { name: "New topic with AI" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await screen.getByRole("button", { name: "My styles · 1" }).click();
  await screen.getByRole("button", { name: "Edit Deep sky" }).click();
  await dialog.getByRole("button", { name: "Delete style" }).click();
  await dialog.getByRole("button", { name: "Confirm deletion" }).click();
  expect(library()).toHaveLength(0);
  expect(ask).not.toHaveBeenCalled();
});

it("saves a standalone rhythm without the original media, then renders a new file with the selected timing", async () => {
  using _library = isolateLibrary();
  {
    await using screen = await render(<MewqReference />);
    const source = new File(
      [
        "\x60\x60\x60videomd-timeline\n#01 0-0.5 | seen #55ecec\n#02 0.5-1 | seen Private forest\n#03 1-1.75 | seen #336699\n\x60\x60\x60",
      ],
      "private-source.md",
    );
    await userEvent.upload(screen.getByLabelText("Reference source"), source);
    await screen.getByRole("checkbox", { name: "#2", exact: true }).click();
    await screen.getByRole("button", { name: "Save reference style" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Style name" }).fill("My pace");
    await dialog.getByRole("radio", { name: "Separate template in My templates" }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    expect(library()[0]).toMatchObject({
      family: "edit",
      durations: [0.5, 0.75],
      standalone: true,
    });
    expect(localStorage.getItem(key)).not.toMatch(/forest|private-source|thumbnail/i);
  }
  await using screen = await render(<MewqDirectShelf personal />);
  await screen.getByRole("button", { name: "Use style" }).click();
  const dialog = page.getByRole("dialog");
  const make = dialog.getByRole("button", { name: "Generate now" });
  await expect.element(make).toBeDisabled();
  await userEvent.upload(dialog.getByLabelText("Add photos, video or music"), await photo());
  await make.click();
  const download = dialog.getByRole("link", { name: "Download video" });
  await expect.element(download).toBeVisible();
  const anchor = download.element() as HTMLAnchorElement;
  expect(anchor.download).toMatch(/\.(mp4|webm)$/);
  const url = anchor.href;
  const file = await (await fetch(url)).blob();
  expect(file.size).toBeGreaterThan(5000);
  const video = dialog.getByLabelText("Video preview").element() as HTMLVideoElement;
  expect(video.poster).toMatch(/^data:image\/jpeg;base64,/);
  await vi.waitFor(() => expect(video.readyState).toBeGreaterThan(0));
  expect(video.duration).toBeCloseTo(38 / 30, 1);
  expect(video.videoHeight).toBe(1280);
  await dialog.getByRole("button", { name: "Back to editing" }).click();
  await expect.element(dialog.getByText("replacement.webp")).toBeVisible();
  await expect(fetch(url)).rejects.toThrow();
});

it("can cancel from the one-click button and keep the editable script", async () => {
  using _library = isolateLibrary();
  await using screen = await render(<MewqDirectShelf />);
  await screen.getByRole("button", { name: "Generate Why does the Moon change shape?" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect
    .element(dialog.getByRole("textbox", { name: "Video title" }))
    .toHaveValue("Why does the Moon change shape?");
  const captions = dialog
    .getByRole("textbox", { name: "Captions · 4 lines" })
    .element() as HTMLTextAreaElement;
  expect(captions.value.split("\n")).toHaveLength(4);
  expect(captions.value).toContain("half of the Moon");
});

it("lets a user request AI suggestions from selected frames only, while local sampling makes no AI request", async () => {
  using _library = isolateLibrary();
  const analyze = vi.fn();
  const generate = vi.fn();
  await using screen = await render(
    <MewqReference onGenerate={generate} send={vi.fn()} onAnalyzeStyle={analyze} />,
  );
  const response = await fetch("/mewq-samples/science-explainer.mp4");
  const video = new File([await response.blob()], "reference.mp4", { type: "video/mp4" });
  await userEvent.upload(screen.getByLabelText("Reference source"), video);
  await screen.getByRole("button", { name: "Save reference style" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByLabelText("Accent color")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(analyze).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: /Analyze style with AI/ }).click();
  expect(generate).not.toHaveBeenCalled();
  expect(analyze).toHaveBeenCalledTimes(1);
  const [prompt, frames] = analyze.mock.calls[0]!;
  expect(prompt).toContain("mewq-style");
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.length).toBeLessThanOrEqual(4);
  expect(frames.every((file: File) => file.type === "image/jpeg")).toBe(true);
});
