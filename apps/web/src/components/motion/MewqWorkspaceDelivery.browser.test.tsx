import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  EnvironmentId,
  ThreadId,
  type MotionDeliveryJob,
  type MotionTimelineCommand,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render, stubGlobal } from "../../../test/render";
import "../../index.css";
import { randomUUID } from "../../lib/utils";
import { MewqWorkspaceDelivery } from "./MewqWorkspaceDelivery";

const run = vi.hoisted(() => vi.fn());
const copyAvailable = vi.hoisted(() => vi.fn());
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => run }));
vi.mock("../../assets/assetUrls", () => ({
  useAssetUrlRefresh: (_environment: unknown, asset: { path: string } | null) => async () => {
    if (asset?.path === "renders/source.mp4") return "data:video/mp4,video%20bytes";
    if (asset?.path === "renders/cover.png") return "data:image/png,cover%20bytes";
    if (asset?.path === "renders/publishing.txt" && copyAvailable())
      return "data:text/plain,publishing%20text";
    return null;
  },
  useAssetUrlState: () => ({ _tag: "Initial" }),
}));

it("keeps old storyboard files accessible alongside the saved cut in a delivery drawer", async () => {
  const story = {
    id: "11111111111111111111111111111111",
    status: "completed",
    source: { kind: "storyboard", relativePath: "renders/published.mp4", title: "Published" },
  } satisfies MotionDeliveryJob;
  const previous = {
    ...story,
    id: "22222222222222222222222222222222",
    source: { kind: "storyboard", relativePath: "renders/first.mp4", title: "First publish" },
    copy: {
      status: "completed",
      origin: "agent",
      relativePath: "renders/copy-22222222222222222222222222222222.txt",
      content: {
        title: "First publish copy",
        summary: "Original summary",
        platformCopy: "Original text",
      },
    },
  } satisfies MotionDeliveryJob;
  const cut = {
    ...story,
    id: "33333333333333333333333333333333",
    source: { kind: "cut", relativePath: "renders/cut.mp4", title: "Cut" },
  } satisfies MotionDeliveryJob;
  run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => ({
    _tag: "Success",
    value: {
      type: "delivery",
      job: input.action.type === "readDelivery" && input.action.kind === "storyboard" ? story : cut,
      history:
        input.action.type === "readDelivery" && input.action.kind === "storyboard"
          ? [story, previous]
          : [cut],
    },
  }));

  await using screen = await render(
    <MewqWorkspaceDelivery
      thread={scopeThreadRef(EnvironmentId.make("delivery"), ThreadId.make("test"))}
      cwd="/delivery-fixture"
      revision="fixture"
      timeline={{ version: 1, video: [], audio: [], sourceVolume: 1 }}
    />,
  );

  await screen.getByRole("button", { name: "Video delivery" }).click();
  const drawer = page.getByRole("dialog", { name: "Video delivery" });
  await expect.element(drawer.getByText("renders/cut.mp4")).toBeVisible();
  await drawer.getByRole("button", { name: "Published storyboard" }).click();
  await expect.element(drawer.getByText("renders/published.mp4")).toBeVisible();
  await drawer.getByRole("combobox", { name: "Publishing package" }).click();
  await page.getByRole("option", { name: "First publish", exact: false }).click();
  await expect.element(drawer.getByText("renders/first.mp4")).toBeVisible();
  await expect.element(drawer.getByRole("button", { name: "Video MP4" })).toBeEnabled();
  await expect.element(drawer.getByRole("button", { name: "Copy TXT" })).toBeEnabled();
  await expect
    .element(drawer.getByRole("button", { name: "Regenerate publishing extras" }))
    .not.toBeInTheDocument();
});

it("streams the selected publishing artifacts and removes an incomplete local folder", async () => {
  copyAvailable.mockReturnValue(true);
  const job = {
    id: "44444444444444444444444444444444",
    status: "completed",
    source: { kind: "storyboard", relativePath: "renders/source.mp4", title: "Published cut" },
    cover: {
      status: "completed",
      origin: "frame",
      relativePath: "renders/cover.png",
      ratio: "16:9",
      width: 1920,
      height: 1080,
    },
    copy: {
      status: "completed",
      origin: "agent",
      relativePath: "renders/publishing.txt",
      content: { title: "Copy fixture", summary: "Summary", platformCopy: "Publishing text" },
    },
  } satisfies MotionDeliveryJob;
  run.mockImplementation(async ({ input }: { input: MotionTimelineCommand }) => ({
    _tag: "Success",
    value: {
      type: "delivery",
      job: input.action.type === "readDelivery" && input.action.kind === "storyboard" ? job : null,
    },
  }));
  const root = await navigator.storage.getDirectory();
  const key = randomUUID();
  const destination = await root.getDirectoryHandle(key, { create: true });
  await using _cleanup = {
    [Symbol.asyncDispose]: () => root.removeEntry(key, { recursive: true }),
  };
  using _picker = stubGlobal("showDirectoryPicker", () => Promise.resolve(destination));
  await using screen = await render(
    <MewqWorkspaceDelivery
      thread={scopeThreadRef(EnvironmentId.make("delivery"), ThreadId.make("test"))}
      cwd="/delivery-fixture"
      revision={null}
    />,
  );

  await screen.getByRole("button", { name: "Video delivery" }).click();
  const drawer = page.getByRole("dialog", { name: "Video delivery" });
  const save = drawer.getByRole("button", { name: "Save delivery folder" });
  await expect.element(save).toBeVisible();
  await save.click();
  const result = drawer.getByText(/^Saved to Published cut/);
  await expect.element(result).toBeVisible();
  const folder = result.element().textContent!.slice("Saved to ".length);
  const directory = await destination.getDirectoryHandle(folder);
  await Promise.all(
    (
      [
        ["video.mp4", "video bytes"],
        ["cover.png", "cover bytes"],
        ["publishing-copy.txt", "publishing text"],
      ] as const
    ).map(async ([name, expected]) => {
      const file = await (await directory.getFileHandle(name)).getFile();
      expect(await file.text()).toBe(expected);
    }),
  );

  copyAvailable.mockReturnValue(false);
  await save.click();
  await expect.element(drawer.getByRole("alert")).toBeVisible();
  const entries = (
    destination as FileSystemDirectoryHandle & { keys: () => AsyncIterable<string> }
  ).keys();
  const remaining: string[] = [];
  for await (const entry of entries) remaining.push(entry);
  expect(remaining).toEqual([folder]);
});
