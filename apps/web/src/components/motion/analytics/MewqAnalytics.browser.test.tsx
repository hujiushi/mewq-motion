import { it, expect } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import "../../../index.css";
import { AnalyticsBoard } from "./MewqAnalytics";
import { reports } from "./reportStore";
import { blankRow } from "./analyticsModel";

async function emptyLedger() {
  await reports({ kind: "clear" });
  return {
    async [Symbol.asyncDispose]() {
      await reports({ kind: "clear" });
    },
  };
}

it("reviews before writing, preserves manual changes on reload and clears just the dashboard", async () => {
  await using _ledger = await emptyLedger();
  const dialog = page.getByRole("dialog");
  const control = (name: string) => dialog.getByRole("button", { name, exact: true });
  {
    await using screen = await render(<AnalyticsBoard />);
    await screen.getByRole("button", { name: "Import report" }).click();
    const file = new File(
      [
        "平台,日期,账号,作品标题,播放量,收益,币种\n抖音,2026-12-01,A,月相,1.2万,85.3,CNY\nYouTube,2026-12-02,B,Orbit,2400,12.5,USD\nDouyin,2026-12-03,A,broken,bad,,CNY",
      ],
      "report.csv",
      { type: "text/csv" },
    );
    await userEvent.upload(dialog.getByLabelText("CSV / TSV / XLSX"), file);
    await control("Review data").click();
    await expect.element(dialog.getByText(/2 records/)).toBeVisible();
    await expect.element(dialog.getByText(/Skipped 1/)).toBeVisible();
    expect((await reports()).rows).toHaveLength(0);
    await control("Save").click();
    await expect.element(screen.getByRole("heading", { name: "Orbit" })).toBeVisible();
    await screen.getByRole("button", { name: "Revenue", exact: true }).click();
    await expect.element(screen.getByRole("button", { name: "USD · Estimated" })).toBeVisible();
    await screen.getByRole("button", { name: "Edit record" }).first().click();
    await dialog.getByLabelText("Revenue", { exact: true }).fill("19.88");
    await control("Review data").click();
    await control("Save").click();
    await expect
      .element(screen.getByRole("article").filter({ hasText: "USD 19.88" }))
      .toBeVisible();
  }
  await using screen = await render(<AnalyticsBoard />);
  await expect.element(screen.getByRole("article").filter({ hasText: "USD 19.88" })).toBeVisible();
  await screen.getByRole("searchbox").fill("Orbit");
  await expect.element(screen.getByRole("heading", { name: "月相" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Clear all reports" }).click();
  await control("Delete").click();
  await expect.element(screen.getByText("See how your videos perform")).toBeVisible();
  expect((await reports()).rows).toHaveLength(0);
});

it("adds a daily total with no fabricated metrics and keeps links across dates", async () => {
  await using _ledger = await emptyLedger();
  await using screen = await render(<AnalyticsBoard />);
  await screen.getByRole("button", { name: "Add record" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabelText("Views").fill("0");
  await dialog.getByRole("button", { name: "Review data" }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(screen.getByRole("heading", { name: "Account total" })).toBeVisible();
  expect((await reports()).rows[0]).toMatchObject({ views: 0, revenue: null });
  const video = { ...blankRow("wechat", "Creator"), title: "My story", videoId: "123", views: 3 };
  const link = { id: "local", title: "Local project", template: "moon" };
  await reports({ kind: "save", rows: [video, { ...video, date: "2023-01-01" }] });
  await reports({ kind: "link", row: video, link });
  expect((await reports()).links.size).toBe(1);
  await reports({ kind: "link", row: video, link: null });
  expect((await reports()).links.size).toBe(0);
});
