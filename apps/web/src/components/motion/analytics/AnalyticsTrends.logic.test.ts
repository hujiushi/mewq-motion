import { expect, it } from "vite-plus/test";
import { blankRow } from "./analyticsModel";
import { buildTrends } from "./AnalyticsTrends";

const first = { ...blankRow("douyin", "test"), date: "2026-01-01" };

it("adds daily records within each platform but distinguishes zeros, gaps and missing metrics", () => {
  const chart = buildTrends(
    [
      { ...first, date: "2026-01-05", views: 0 },
      { ...first, views: 130 },
      { ...first, account: "other", views: 8 },
      { ...first, platform: "bilibili", views: null, date: "2026-01-02" },
    ],
    "views",
  );
  expect(chart.days).toEqual(["2026-01-01", "2026-01-02", "2026-01-05"]);
  expect(chart.positions).toEqual([0, 0.25, 1]);
  expect(chart.lines).toEqual([
    { platform: "douyin", values: [138, null, 0], total: 138 },
    { platform: "bilibili", values: [null, null, null], total: null },
  ]);
});

it("keeps currency and revenue stages separate and preserves fractional cents", () => {
  const rows = [
    { ...first, revenue: 0.1 },
    { ...first, revenue: 0.2, account: "other" },
    { ...first, revenue: 0.0001, account: "short" },
    { ...first, revenue: 1500, account: "paid", status: "paid" as const },
    { ...first, revenue: 900, account: "usd", currency: "USD" as const },
  ];
  expect(
    buildTrends(rows, "revenue", { currency: "CNY", status: "estimated" }).lines[0]?.total,
  ).toBe(0.3001);
  expect(buildTrends(rows, "revenue", { currency: "CNY", status: "paid" }).lines[0]?.total).toBe(
    1500,
  );
  expect(
    buildTrends(rows, "revenue", { currency: "USD", status: "estimated" }).lines[0]?.total,
  ).toBe(900);
  expect(
    buildTrends(rows, "revenue", { currency: "EUR", status: "paid" }).lines[0]?.total,
  ).toBeNull();
});

it("scales to negative daily changes and handles a single reported date", () => {
  expect(buildTrends([{ ...first, followers: -4 }], "followers")).toMatchObject({
    lower: -4,
    upper: 0,
    positions: [0.5],
    lines: [{ total: -4 }],
  });
});
