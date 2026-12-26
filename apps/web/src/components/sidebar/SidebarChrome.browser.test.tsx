import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";
import "../../index.css";

vi.mock("./SidebarUpdatePill", () => ({
  SidebarUpdateArchitectureWarning: () => null,
  SidebarUpdatePill: () => (
    <li className="ml-auto shrink-0">
      <button type="button" className="size-8" aria-label="Updates">
        ↑
      </button>
    </li>
  ),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useIssuesSupported: () => true,
  usePullRequestsSupported: () => true,
}));

it("hides developer footer tools by default and shows Settings alongside updates", async () => {
  using stack = new DisposableStack();
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, motionDeveloperMode: false });

  await using screen = await render(
    <SidebarProvider>
      <div className="w-80">
        <SidebarChromeFooter />
      </div>
    </SidebarProvider>,
    { router: "/env/thread" },
  );
  await expect.element(screen.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Updates", exact: true })).toBeVisible();
  for (const hidden of ["Pull requests", "Issues", "Usage"]) {
    await expect
      .element(screen.getByRole("button", { name: hidden, exact: true }))
      .not.toBeInTheDocument();
  }
});

it("opens Usage directly alongside supported project tools when developer mode is enabled", async () => {
  using stack = new DisposableStack();
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, motionDeveloperMode: true });

  await using screen = await render(
    <SidebarProvider>
      <div className="w-80">
        <SidebarChromeFooter />
      </div>
    </SidebarProvider>,
    { router: "/env/thread" },
  );
  const names = ["Settings", "Pull requests", "Issues", "Usage", "Updates"];
  const buttons = names.map((name) => screen.getByRole("button", { name, exact: true }));
  for (const button of buttons) {
    await expect.element(button).toBeVisible();
  }
  for (const width of [320, 232]) {
    const row = buttons[0]!.element().closest("ul")!;
    row.style.width = String(width - 16) + "px";
    const bounds = buttons.map((button) => button.element().getBoundingClientRect());
    for (const [i, rect] of bounds.entries()) {
      expect(rect.top + rect.height / 2).toBeCloseTo(bounds[0]!.top + bounds[0]!.height / 2, 0);
      if (i > 0) expect(rect.left).toBeGreaterThanOrEqual(bounds[i - 1]!.right);
    }
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  }
  await screen.getByRole("button", { name: "Usage", exact: true }).click();
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/usage"));
});
