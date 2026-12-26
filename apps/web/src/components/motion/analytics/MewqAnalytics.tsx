import { useGT, useLocale } from "gt-react";
import {
  ChartNoAxesCombinedIcon,
  DownloadIcon,
  ExternalLinkIcon,
  Link2Icon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { isElectron } from "../../../env";
import { ensureLocalApi } from "../../../localApi";
import { WorkspacePageHeader } from "../../WorkspacePageHeader";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { SidebarInset } from "../../ui/sidebar";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../../ui/dialog";
import { AnalyticsTrends } from "./AnalyticsTrends";
import { LinkVideoDialog } from "./LinkVideoDialog";
import { ReportEditor, Choice, useReportLabels, downloadReport } from "./ReportEditor";
import {
  blankRow,
  forChart,
  isTotal,
  localDate,
  platforms,
  publication,
  rowId,
  type Platform,
  type ReportRow,
  type Reports,
} from "./analyticsModel";
import { reports, type Change } from "./reportStore";

const sites = {
  douyin: "https://creator.douyin.com/",
  bilibili: "https://member.bilibili.com/",
  wechat: "https://channels.weixin.qq.com/",
  youtube: "https://studio.youtube.com/",
  x: "https://x.com/i/account_analytics",
};

type Action =
  | { mode: "manual" | "file" | "edit"; row: ReportRow }
  | { mode: "link"; row: ReportRow }
  | { mode: "delete"; row: ReportRow }
  | { mode: "clear" };
const pageSize = 25;

export default function MewqAnalytics() {
  const gt = useGT();
  return (
    <SidebarInset role="main" className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <span className="text-sm font-medium">{gt("Analytics")}</span>
      </WorkspacePageHeader>
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto border-t border-border">
        <AnalyticsBoard />
      </div>
    </SidebarInset>
  );
}

export function AnalyticsBoard() {
  const gt = useGT();
  const locale = useLocale();
  const labels = useReportLabels();
  const [data, setData] = useState<Reports>();
  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const [account, setAccount] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [filterLink, setFilterLink] = useState("");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read the device-local ledger only while the analytics route is open.
  useEffect(() => {
    let active = true;
    void reports().then(
      (value) => {
        if (active) setData(value);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  async function update(change?: Change) {
    if (busy) return false;
    setBusy(true);
    setError(false);
    try {
      const next = await reports(change);
      setData(next);
      setAction(undefined);
      if (change?.kind === "clear" || (change?.kind === "save" && action?.mode !== "edit")) {
        reset();
      }
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function reset() {
    setStart("");
    setEnd("");
    setPlatform("all");
    setAccount("");
    setFilterLink("");
    setQuery("");
    setPage(0);
  }
  const rows = data?.rows ?? [];
  const accounts = [
    ...new Set(
      rows
        .filter((row) => platform === "all" || row.platform === platform)
        .map((row) => row.account),
    ),
  ];
  const filterAccount = accounts.includes(account) ? account : "";
  const linked = filterLink
    ? [...(data?.links.values() ?? [])].find((link) => link.id === filterLink)
    : undefined;
  const filtered = rows.filter(
    (row) =>
      (platform === "all" || row.platform === platform) &&
      (!filterAccount || row.account === filterAccount) &&
      (!start || row.date >= start) &&
      (!end || row.date <= end) &&
      (!linked || data?.links.get(publication(row))?.id === linked.id),
  );
  const needle = query.trim().toLocaleLowerCase();
  const matches = needle
    ? filtered.filter((row) => {
        const link = data?.links.get(publication(row));
        return [row.title, row.videoId, row.account, link?.title, link?.template].some((value) =>
          value?.toLocaleLowerCase().includes(needle),
        );
      })
    : filtered;
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const index = Math.min(page, last);
  const initial = blankRow(
    platform === "all" ? "douyin" : platform,
    filterAccount || gt("Main account"),
  );
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const name = (r: ReportRow) => (isTotal(r) ? gt("Account total") : r.title || r.videoId);
  const empty = !rows.length;
  return (
    <div className="@container mx-auto max-w-screen-2xl space-y-5 px-4 py-6 sm:px-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{gt("Analytics")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {gt("Local reports · Import new data to refresh. No automatic account access.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!data || busy}
            onClick={() => setAction({ mode: "manual", row: initial })}
          >
            <PlusIcon />
            {gt("Add record")}
          </Button>
          <Button
            variant="motion"
            disabled={!data || busy}
            onClick={() => setAction({ mode: "file", row: initial })}
          >
            <UploadIcon />
            {gt("Import report")}
          </Button>
        </div>
      </div>
      {error && (
        <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
          {gt("Could not access local reports.")}
          <Button variant="outline" onClick={() => void update()}>
            {gt("Retry")}
          </Button>
        </div>
      )}
      {!data && !error && <p role="status">{gt("Loading…")}</p>}
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              {gt("Creator portals")}
            </span>
            {platforms.map((key) => (
              <Button
                key={key}
                size="sm"
                variant="outline"
                onClick={() =>
                  void ensureLocalApi()
                    .shell.openExternal(sites[key])
                    .catch(() => setError(true))
                }
              >
                {labels.platforms[key]}
                <ExternalLinkIcon />
              </Button>
            ))}
          </div>
          {empty ? (
            <section className="mx-auto flex max-w-2xl flex-col items-center gap-4 rounded-2xl border border-border bg-card px-6 py-12 text-center">
              <div className="rounded-xl bg-mewq-accent/10 p-4 text-mewq-accent">
                <ChartNoAxesCombinedIcon className="size-8" />
              </div>
              <h2 className="text-xl font-semibold">{gt("See how your videos perform")}</h2>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                {gt(
                  "Export a daily report from a creator portal, then import CSV, TSV or XLSX. Link the same video across platforms to compare its results.",
                )}
              </p>
              <Button variant="outline" onClick={() => downloadReport([])}>
                <DownloadIcon />
                {gt("Download CSV template")}
              </Button>
            </section>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-44">
                  <Choice
                    name={gt("Platform")}
                    options={[
                      { value: "all" as const, label: gt("All platforms") },
                      ...platforms.map((value) => ({ value, label: labels.platforms[value] })),
                    ]}
                    value={platform}
                    onChange={(v) => {
                      setPlatform(v);
                      setAccount("");
                      setPage(0);
                    }}
                  />
                </div>
                <div className="w-44">
                  <Choice
                    name={gt("Account")}
                    options={[
                      { value: "", label: gt("All accounts") },
                      ...accounts.map((value) => ({ value, label: value })),
                    ]}
                    value={filterAccount}
                    onChange={(v) => {
                      setAccount(v);
                      setPage(0);
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {[1, 7, 30].map((days) => (
                    <Button
                      key={days}
                      size="sm"
                      variant={
                        start === localDate(1 - days) && end === localDate() ? "motion" : "ghost"
                      }
                      onClick={() => {
                        setStart(localDate(1 - days));
                        setEnd(localDate());
                        setPage(0);
                      }}
                    >
                      {days === 1 ? gt("Today") : gt("Last {days} days", { days })}
                    </Button>
                  ))}
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <Input
                    type="date"
                    aria-label={gt("Start date")}
                    value={start}
                    onValueChange={(v) => {
                      setStart(v);
                      setPage(0);
                    }}
                  />
                  <span>–</span>
                  <Input
                    type="date"
                    aria-label={gt("End date")}
                    value={end}
                    onValueChange={(v) => {
                      setEnd(v);
                      setPage(0);
                    }}
                  />
                </div>
                <Button size="sm" variant="ghost" onClick={reset}>
                  {gt("Reset")}
                </Button>
              </div>
              {linked && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setFilterLink("");
                    setPage(0);
                  }}
                >
                  {linked.title} ×
                </Button>
              )}
              {!filtered.length ? (
                <p role="status" className="py-8 text-center text-sm text-muted-foreground">
                  {start && end && start > end
                    ? gt("Start date must precede end date.")
                    : gt("No matching records.")}
                </p>
              ) : (
                <>
                  <AnalyticsTrends
                    rows={forChart(filtered)}
                    labels={labels.platforms}
                    statusLabels={labels.statuses}
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {gt(
                      "Platforms count views differently. Account totals take precedence over video metrics for the same day. A dash means unavailable.",
                    )}
                  </p>
                </>
              )}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-semibold">
                    {gt("Daily records · {count}", { count: matches.length })}
                  </h2>
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    <div className="w-60 max-w-full">
                      <Input
                        type="search"
                        aria-label={gt("Search records")}
                        value={query}
                        placeholder={gt("Search records")}
                        onValueChange={(v) => {
                          setQuery(v);
                          setPage(0);
                        }}
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!matches.length}
                      onClick={() => downloadReport(matches)}
                    >
                      <DownloadIcon />
                      {gt("Export CSV")}
                    </Button>
                  </div>
                </div>
                <div className="divide-y divide-border rounded-xl border border-border bg-card">
                  {matches.slice(index * pageSize, (index + 1) * pageSize).map((row) => {
                    const link = data.links.get(publication(row));
                    return (
                      <article
                        key={rowId(row)}
                        className="grid min-w-0 items-center gap-3 p-4 @4xl:grid-cols-[minmax(12rem,1fr)_minmax(11rem,auto)_minmax(9rem,auto)_auto]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs text-muted-foreground">
                            {row.date} · {labels.platforms[row.platform]} · {row.account}
                          </p>
                          <h3 className="line-clamp-2 text-sm font-medium wrap-anywhere">
                            {name(row)}
                          </h3>
                          {link && (
                            <button
                              type="button"
                              className="max-w-full cursor-pointer truncate text-left text-xs text-mewq-accent hover:underline"
                              onClick={() => {
                                reset();
                                setFilterLink(link.id);
                              }}
                            >
                              {gt("Compare · {title}", { title: link.title })}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs tabular-nums">
                          {(["views", "followers", "likes", "comments"] as const).map((k) => (
                            <span key={k}>
                              <span className="text-muted-foreground">{labels.metrics[k]}</span>{" "}
                              {row[k] === null ? "–" : number.format(row[k])}
                            </span>
                          ))}
                        </div>
                        <div className="text-sm font-medium tabular-nums">
                          {row.revenue === null ? (
                            "–"
                          ) : (
                            <>
                              {row.currency} {number.format(row.revenue)}
                              <p className="text-xs text-muted-foreground">
                                {labels.statuses[row.status]}
                              </p>
                            </>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          {!isTotal(row) && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => setAction({ mode: "link", row })}
                            >
                              <Link2Icon />
                              {link ? gt("Change link") : gt("Link video")}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={gt("Edit record")}
                            onClick={() => setAction({ mode: "edit", row })}
                          >
                            <PencilIcon />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={gt("Delete record")}
                            onClick={() => setAction({ mode: "delete", row })}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3">
                  <Button
                    variant="ghost-destructive"
                    size="sm"
                    onClick={() => setAction({ mode: "clear" })}
                  >
                    {gt("Clear all reports")}
                  </Button>
                  {last > 0 && (
                    <>
                      <Button
                        variant="outline"
                        className="ml-auto"
                        size="sm"
                        disabled={index === 0}
                        onClick={() => setPage(index - 1)}
                      >
                        {gt("Previous")}
                      </Button>
                      <span className="text-xs">
                        {index + 1} / {last + 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={index === last}
                        onClick={() => setPage(index + 1)}
                      >
                        {gt("Next")}
                      </Button>
                    </>
                  )}
                </div>
              </section>
            </>
          )}
        </>
      )}
      {action && (action.mode === "clear" || action.mode === "delete") ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setAction(undefined);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>
                {action.mode === "clear" ? gt("Clear all reports") : gt("Delete record")}
              </DialogTitle>
              <DialogDescription>
                {action.mode === "clear"
                  ? gt(
                      "This removes all local reports and links, including hidden records. Your videos will be kept.",
                    )
                  : labels.platforms[action.row.platform] +
                    " · " +
                    action.row.date +
                    " · " +
                    name(action.row)}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAction(undefined)}>
                {gt("Cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() =>
                  void update(
                    action.mode === "clear"
                      ? { kind: "clear" }
                      : { kind: "delete", row: action.row },
                  )
                }
              >
                {gt("Delete")}
              </Button>
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      ) : action?.mode === "link" ? (
        <LinkVideoDialog
          title={name(action.row)}
          current={data?.links.get(publication(action.row)) ?? null}
          onLink={(link) => void update({ kind: "link", row: action.row, link })}
          onClose={() => setAction(undefined)}
        />
      ) : (
        action && (
          <ReportEditor
            mode={action.mode}
            initial={action.row}
            existing={rows}
            busy={busy}
            onClose={() => setAction(undefined)}
            onSave={(rows) => update({ kind: "save", rows })}
          />
        )
      )}
    </div>
  );
}
