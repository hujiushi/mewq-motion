import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import "../../../index.css";
import { LinkVideoDialog } from "./LinkVideoDialog";

const library = vi.hoisted(() => ({ run: vi.fn(), ids: ["local", "remote"] }));
vi.mock("../../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../state/environments")>()),
  useConnectedEnvironmentIds: () => library.ids,
  useEnvironments: () => ({
    environments: library.ids.map((environmentId) => ({ environmentId, label: environmentId })),
  }),
}));
vi.mock("../../../state/use-atom-command", () => ({ useAtomCommand: () => library.run }));

it("matches the right host across pages and can unlink even when no search result remains", async () => {
  library.run.mockImplementation(async ({ environmentId, input }) => {
    const more = environmentId === "remote" && !input.action.after;
    const title = more ? "Road" : "Orbit";
    return {
      _tag: "Success",
      value: {
        type: "videoLibrary",
        next: more ? "first" : undefined,
        items: [
          {
            threadId: "same",
            conversation: "Science",
            video: {
              id: title,
              title,
              versions: [{ title, updatedAt: "2025", template: more ? "Drive" : "Lunar" }],
            },
          },
        ],
      },
    };
  });
  const current = {
    id: JSON.stringify(["local", "same", "Orbit"]),
    title: "Orbit",
    template: "Lunar",
  };
  const onLink = vi.fn();
  await using _screen = await render(
    <LinkVideoDialog title="Orbit" current={current} onLink={onLink} onClose={vi.fn()} />,
  );
  const dialog = page.getByRole("dialog");
  const search = dialog.getByLabelText("Search videos");
  await search.fill("LuNar");
  await dialog.getByRole("button", { name: "Load more" }).click();
  await expect
    .element(dialog.getByRole("button", { name: /Orbit.*local/ }))
    .toHaveAttribute("aria-pressed", "true");
  const remote = dialog.getByRole("button", { name: /Orbit.*remote/ });
  await expect.element(remote).toHaveAttribute("aria-pressed", "false");
  await remote.click();
  expect(onLink).toHaveBeenCalledWith({
    ...current,
    id: JSON.stringify(["remote", "same", "Orbit"]),
  });
  await search.fill("unknown");
  await expect.element(dialog.getByText("No videos match this view.")).toBeVisible();
  await dialog.getByRole("button", { name: "Unlink video" }).click();
  expect(onLink).toHaveBeenLastCalledWith(null);
});
