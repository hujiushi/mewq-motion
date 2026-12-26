import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { RecentCreations, VideoFrameCover } from "./MewqVideoLibrary";

it("uses a real frame for a missing video cover and clears it on source change", async () => {
  await using screen = await render(<VideoFrameCover src="/mewq-samples/science-explainer.mp4" />);
  const pixelAlpha = () =>
    screen.container.querySelector("canvas")?.getContext("2d")?.getImageData(240, 135, 1, 1)
      .data[3];
  await vi.waitFor(() => expect(pixelAlpha()).toBe(255));
  await screen.rerender(<VideoFrameCover src="data:video/mp4;base64,AAAA" />);
  expect(pixelAlpha()).toBe(0);
});

const hosts = vi.hoisted(() => ({ run: vi.fn(), ids: ["local", "remote"] }));
vi.mock("../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/environments")>()),
  useConnectedEnvironmentIds: () => hosts.ids,
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => hosts.run }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));

it("renders local videos before a remote failure and reorders on reconnect", async () => {
  const remote = Promise.withResolvers<unknown>();
  const page = (title: string, date: string) => {
    const item = {
      threadId: "same",
      conversation: "chat",
      video: { id: "film", title, versions: [{ title, status: "draft", updatedAt: date }] },
    };
    return { _tag: "Success", value: { type: "videoLibrary", items: [item, item] } };
  };
  hosts.run.mockImplementation(({ environmentId }) =>
    environmentId === "local" ? Promise.resolve(page("Local movie", "2025")) : remote.promise,
  );
  await using screen = await render(<RecentCreations />);
  await vi.waitFor(() => expect(screen.container.textContent).toContain("Local movie"));
  expect(screen.container.querySelector('[role="status"]')).toBeTruthy();
  remote.resolve({ _tag: "Failure" });
  await vi.waitFor(() => expect(screen.container.querySelector('[role="alert"]')).toBeTruthy());
  hosts.ids = ["local"];
  await screen.rerender(<RecentCreations />);
  hosts.run.mockImplementation(({ environmentId }) =>
    Promise.resolve(
      environmentId === "local" ? page("Local movie", "2025") : page("Remote movie", "2026"),
    ),
  );
  hosts.ids = ["local", "remote"];
  await screen.rerender(<RecentCreations />);
  await vi.waitFor(() => expect(screen.container.textContent).toMatch(/Remote movie.*Local movie/));
  expect(screen.container.querySelectorAll("button")).toHaveLength(2);
});
