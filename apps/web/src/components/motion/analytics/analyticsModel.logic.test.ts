import { expect, it } from "vite-plus/test";
import { blankRow, forChart, mergeReport, localDate } from "./analyticsModel";

it("de-duplicates daily snapshots and merges a separate revenue file without losing views", () => {
  const original = { ...blankRow("douyin", "A"), videoId: "11", title: "Moon", views: 2500 };
  const money = { ...blankRow("douyin", "A"), videoId: "11", revenue: 2.3 };
  const merge = mergeReport([original], [money, money, { ...original, views: 2600 }]);
  expect(merge.updated).toBe(1);
  expect(merge.rows).toEqual([{ ...original, views: 2600, revenue: 2.3 }]);
  expect(
    mergeReport(
      [original],
      [
        { ...original, account: "B" },
        { ...original, date: localDate(-1) },
        { ...original, platform: "x" },
      ],
    ).updated,
  ).toBe(0);
});
it("prioritizes account totals only where the metric, currency and status match", () => {
  const account = { ...blankRow("youtube", "A"), views: 100, likes: 0, revenue: 5 };
  const video = { ...account, title: "Sample", views: 80, likes: 5, followers: 10, revenue: 3 };
  const other = { ...video, title: "Other", currency: "EUR" as const };
  const result = forChart([account, video, other]);
  expect(result[1]).toMatchObject({ views: null, likes: null, followers: 10, revenue: null });
  expect(result[2]?.revenue).toBe(3);
  expect(video.views).toBe(80);
  expect(localDate(-1, new Date(2024, 2, 1))).toBe("2024-02-29");
});
