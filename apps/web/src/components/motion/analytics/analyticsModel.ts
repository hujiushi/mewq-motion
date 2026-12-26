export const platforms = ["douyin", "bilibili", "wechat", "youtube", "x"] as const;
export const currencies = ["CNY", "USD", "EUR", "HKD"] as const;
export const statuses = ["estimated", "settled", "paid"] as const;
export type Platform = (typeof platforms)[number];
export type Currency = (typeof currencies)[number];
export type RevenueStatus = (typeof statuses)[number];
export const metrics = ["views", "likes", "comments", "followers", "revenue"] as const;
export type ReportRow = {
  platform: Platform;
  account: string;
  date: string;
  title: string;
  videoId: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  followers: number | null;
  revenue: number | null;
  currency: Currency;
  status: RevenueStatus;
};
export type VideoLink = { id: string; title: string; template: string };
export type Reports = { rows: ReportRow[]; links: Map<string, VideoLink> };

export function localDate(offset = 0, date = new Date()) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
}
export function blankRow(platform: Platform, account: string): ReportRow {
  return {
    platform,
    account,
    date: localDate(),
    title: "",
    videoId: "",
    views: null,
    likes: null,
    comments: null,
    followers: null,
    revenue: null,
    currency: platform === "youtube" || platform === "x" ? "USD" : "CNY",
    status: "estimated",
  };
}
export function publication(row: ReportRow) {
  return JSON.stringify([
    row.platform,
    row.account,
    row.videoId ? "id" : "title",
    row.videoId || row.title,
  ]);
}
export function rowId(row: ReportRow) {
  return publication(row) + row.date;
}
export function isTotal(row: ReportRow) {
  return !row.title && !row.videoId;
}

// A platform's account totals supersede the same daily metric on individual videos.
// Keep video rows intact in the ledger for drill-down.
export function forChart(rows: readonly ReportRow[]) {
  const totals = new Map<string, ReportRow>();
  const key = (r: ReportRow) => JSON.stringify([r.platform, r.account, r.date]);
  for (const row of rows) if (isTotal(row)) totals.set(key(row), row);
  if (!totals.size) return rows;
  return rows.flatMap((row) => {
    const total = totals.get(key(row));
    if (!total || isTotal(row)) return [row];
    const copy = { ...row };
    for (const metric of metrics) {
      if (metric === "revenue" && (total.currency !== row.currency || total.status !== row.status))
        continue;
      if (total[metric] !== null) copy[metric] = null;
    }
    return metrics.some((metric) => copy[metric] !== null) ? [copy] : [];
  });
}
export function mergeReport(existing: readonly ReportRow[], incoming: readonly ReportRow[]) {
  const current = new Map(existing.map((r) => [rowId(r), r]));
  const changes = new Map<string, ReportRow>();
  for (const item of incoming) {
    const key = rowId(item);
    const prev = changes.get(key) ?? current.get(key);
    const row = { ...item };
    if (prev) {
      for (const metric of metrics) row[metric] ??= prev[metric];
      row.title ||= prev.title;
      if (item.revenue === null) {
        row.currency = prev.currency;
        row.status = prev.status;
      }
    }
    changes.set(key, row);
  }
  return {
    rows: [...changes.values()],
    updated: [...changes.keys()].filter((k) => current.has(k)).length,
  };
}

export function csv(rows: readonly ReportRow[]) {
  const columns = Object.keys(blankRow("douyin", "")) as (keyof ReportRow)[];
  const encode = (v: ReportRow[keyof ReportRow]) => {
    if (typeof v !== "string") return String(v ?? "");
    const safe = /^\s*[=+@-]/.test(v) ? "'" + v : v;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return (
    "\uFEFF" +
    columns.join(",") +
    "\r\n" +
    rows.map((row) => columns.map((k) => encode(row[k])).join(",")).join("\r\n")
  );
}
