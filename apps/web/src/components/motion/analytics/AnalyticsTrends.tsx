import { useGT, useLocale } from "gt-react";
import { useState } from "react";
import { Button } from "../../ui/button";
import {
  metrics,
  platforms,
  type Platform,
  type ReportRow,
  type RevenueStatus,
} from "./analyticsModel";

const colors = {
  douyin: "text-violet-700 dark:text-violet-400",
  bilibili: "text-sky-700 dark:text-sky-400",
  wechat: "text-emerald-700 dark:text-emerald-400",
  youtube: "text-red-600 dark:text-red-400",
  x: "text-foreground",
} satisfies Record<Platform, string>;

type Metric = (typeof metrics)[number];
type Ledger = Pick<ReportRow, "currency" | "status">;
const ledgerKey = (row: Ledger) => row.currency + "-" + row.status;
const dayNumber = (date: string) => Date.parse(date) / 86_400_000;

function revenueOptions(rows: readonly ReportRow[]) {
  const options = new Map<string, Ledger>();
  for (const row of rows) {
    if (row.revenue !== null) options.set(ledgerKey(row), row);
  }
  return [...options.values()].toSorted((a, b) => ledgerKey(a).localeCompare(ledgerKey(b)));
}

export function buildTrends(rows: readonly ReportRow[], metric: Metric, ledger?: Ledger) {
  const dates = new Set<string>();
  const series = new Map<Platform, Map<string, number>>();
  const earnings = new Map<Platform, Map<string, Ledger & { units: number }>>();
  const divisor = metric === "revenue" ? 10_000 : 1;
  for (const row of rows) {
    dates.add(row.date);
    const daily = series.get(row.platform) ?? new Map<string, number>();
    series.set(row.platform, daily);
    if (metric === "views" && row.revenue !== null) {
      const amounts = earnings.get(row.platform) ?? new Map<string, Ledger & { units: number }>();
      const key = ledgerKey(row);
      const units = (amounts.get(key)?.units ?? 0) + Math.round(row.revenue * 10000);
      amounts.set(key, { currency: row.currency, status: row.status, units });
      earnings.set(row.platform, amounts);
    }
    const value = row[metric];
    if (value === null) continue;
    if (
      metric === "revenue" &&
      (!ledger || row.status !== ledger.status || row.currency !== ledger.currency)
    )
      continue;
    daily.set(row.date, (daily.get(row.date) ?? 0) + Math.round(value * divisor));
  }

  const days = [...dates].sort();
  const offsets = days.map(dayNumber);
  const start = offsets[0] ?? 0;
  const end = offsets.at(-1) ?? 0;
  const positions = offsets.map((date) => (end > start ? (date - start) / (end - start) : 0.5));
  let lower = 0;
  let upper = 0;
  const lines = platforms
    .filter((platform) => series.has(platform))
    .map((platform) => {
      const daily = series.get(platform)!;
      let sum = 0;
      const values = days.map((day) => {
        const units = daily.get(day);
        if (units === undefined) return null;
        sum += units;
        const value = units / divisor;
        lower = Math.min(lower, value);
        upper = Math.max(upper, value);
        return value;
      });
      return { platform, values, total: daily.size ? sum / divisor : null };
    });
  return { days, offsets, positions, lines, lower, upper, earnings };
}

function TrendPlot({
  data,
  statusLabels,
  label,
  labels,
  number,
}: {
  data: ReturnType<typeof buildTrends>;
  statusLabels: Record<RevenueStatus, string>;
  label: string;
  labels: Record<Platform, string>;
  number: Intl.NumberFormat;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [cursor, setCursor] = useState<number | null>(null);
  const { days, offsets, positions, lines, lower, upper } = data;
  const last = days.length - 1;
  const selected = cursor !== null && cursor <= last ? cursor : null;
  const selectedDay = last === 0 ? days[0] : selected === null ? undefined : days[selected];
  const missing = gt("No data");
  const cards = lines.map(({ platform, total, values }) => {
    const value = selected === null ? total : values[selected];
    return { platform, text: value == null ? missing : number.format(value) };
  });
  const extent = upper - lower || 1;
  const y = (value: number) => (lower === upper ? 0.5 : (upper - value) / extent);
  const ticks = [0, ...[upper, lower].filter((value) => Math.abs(value) / extent > 0.12)];
  if (ticks.length === 2 && extent >= 4) ticks.push(Math.round((upper + lower) / 2));
  const axis = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: extent < 1 ? 4 : 2,
  });
  const showPlot = last > 0 && lines.some((line) => line.total !== null);
  const initial = selected ?? last;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground tabular-nums">
        <span>{selectedDay ?? gt("Period total")}</span>
        {showPlot && <span>{gt("Missing days are left blank.")}</span>}
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2">
        {cards.map(({ platform, text }) => (
          <div
            key={platform}
            className="min-w-0 rounded-lg border border-border bg-background/60 px-3 py-2"
          >
            <dt className="flex items-center gap-2 text-xs font-medium">
              <span aria-hidden className={colors[platform]}>
                <span className="block size-2 rounded-full bg-current" />
              </span>
              {labels[platform]}
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums wrap-anywhere">
              {text === missing ? (
                <span className="text-xs font-normal text-muted-foreground">{text}</span>
              ) : (
                text
              )}
            </dd>
            {selected === null &&
              Array.from(data.earnings.get(platform)?.values() ?? [], (item) => (
                <dd
                  key={ledgerKey(item)}
                  className="mt-1 text-xs tabular-nums text-muted-foreground wrap-anywhere"
                >
                  {statusLabels[item.status]} · {item.currency}{" "}
                  {(item.units / 10000).toLocaleString(locale, { maximumFractionDigits: 4 })}
                </dd>
              ))}
          </div>
        ))}
      </dl>
      {showPlot && (
        <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 pt-2 text-xs text-muted-foreground tabular-nums">
          <div aria-hidden className="relative h-36">
            <span className="invisible">
              {ticks.map((value) => axis.format(value)).toSorted((a, b) => b.length - a.length)[0]}
            </span>
            {ticks.map((value) => (
              <span
                key={value}
                className="absolute right-0 -translate-y-1/2"
                style={{ top: y(value) * 100 + "%" }}
              >
                {axis.format(value)}
              </span>
            ))}
          </div>
          <div
            className="relative mr-1 h-36 cursor-crosshair touch-pan-y rounded-sm -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={initial}
            aria-valuetext={[
              days[initial],
              ...cards.map((card) => labels[card.platform] + " " + card.text),
            ].join(" · ")}
            onFocus={() => setCursor(last)}
            onBlur={() => setCursor(null)}
            onKeyDown={(event) => {
              const keys: Record<string, number> = {
                ArrowLeft: initial - 1,
                ArrowDown: initial - 1,
                ArrowRight: initial + 1,
                ArrowUp: initial + 1,
                Home: 0,
                End: last,
              };
              const index = keys[event.key];
              if (typeof index !== "number") return;
              event.preventDefault();
              setCursor(Math.min(last, Math.max(0, index)));
            }}
            onPointerMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const target = (event.clientX - rect.left) / rect.width;
              const right = positions.findIndex((x) => x >= target);
              setCursor(
                right < 0
                  ? last
                  : right > 0 && target - positions[right - 1]! < positions[right]! - target
                    ? right - 1
                    : right,
              );
            }}
            onPointerLeave={() => setCursor(null)}
          >
            <svg
              aria-hidden
              className="size-full overflow-visible"
              viewBox="0 0 800 144"
              preserveAspectRatio="none"
            >
              {ticks.map((value) => (
                <line
                  key={value}
                  x1={0}
                  x2={800}
                  y1={144 * y(value)}
                  y2={144 * y(value)}
                  stroke="currentColor"
                  className="text-border"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {lines.map(({ values, platform }) => {
                let previous = Number.NEGATIVE_INFINITY;
                const path = values
                  .map((value, index) => {
                    if (value === null) return "";
                    const date = offsets[index]!;
                    const start = date - previous !== 1;
                    previous = date;
                    const position =
                      (positions[index]! * 800).toFixed(2) + " " + (y(value) * 144).toFixed(2);
                    return (start ? "M" : "L") + position + (start ? "h0" : "");
                  })
                  .join("");
                return (
                  <path
                    key={platform}
                    d={path}
                    className={colors[platform]}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>
            {selected !== null && (
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-foreground/40"
                style={{ left: positions[selected]! * 100 + "%" }}
              >
                {lines.map(({ platform, values }) => {
                  const value = values[selected];
                  return value == null ? null : (
                    <span key={platform} className={colors[platform]}>
                      <span
                        className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card"
                        style={{ top: y(value) * 100 + "%" }}
                      />
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <div className="col-start-2 mt-2 flex justify-between gap-1">
            <span>{days[0]}</span>
            <span>{days[last]}</span>
          </div>
        </div>
      )}
    </>
  );
}

export function AnalyticsTrends({
  rows,
  labels,
  statusLabels,
}: {
  rows: readonly ReportRow[];
  labels: Record<Platform, string>;
  statusLabels: Record<RevenueStatus, string>;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [chosen, setMetric] = useState<Metric>("views");
  const [ledgerId, setLedgerId] = useState("");
  const available = metrics.filter((key) => rows.some((row) => row[key] !== null));
  const metric = available.includes(chosen) ? chosen : (available[0] ?? "views");
  const options = metric === "revenue" ? revenueOptions(rows) : [];
  const ledger = options.find((item) => ledgerKey(item) === ledgerId) ?? options[0];
  const data = buildTrends(rows, metric, ledger);
  const names: Record<Metric, string> = {
    views: gt("Views"),
    followers: gt("New followers"),
    likes: gt("Likes"),
    comments: gt("Comments"),
    revenue: gt("Revenue"),
  };
  const number = new Intl.NumberFormat(
    locale,
    ledger
      ? {
          style: "currency",
          currency: ledger.currency,
          currencyDisplay: "code",
          maximumFractionDigits: 4,
        }
      : {},
  );
  if (!rows.length) return null;
  return (
    <section
      className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4"
      aria-label={gt("Daily trends")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{gt("Daily trends")}</h2>
        <div className="flex flex-wrap gap-1">
          {metrics.map((key) => (
            <Button
              key={key}
              size="compact"
              variant={key === metric ? "motion" : "ghost"}
              aria-pressed={key === metric}
              disabled={!available.includes(key)}
              onClick={() => setMetric(key)}
            >
              {names[key]}
            </Button>
          ))}
        </div>
      </div>
      {!!options.length && (
        <div className="flex flex-wrap gap-1">
          {options.map((item) => (
            <Button
              key={ledgerKey(item)}
              size="xs"
              variant={item === ledger ? "motion" : "outline"}
              aria-pressed={item === ledger}
              onClick={() => setLedgerId(ledgerKey(item))}
            >
              {item.currency} · {statusLabels[item.status]}
            </Button>
          ))}
        </div>
      )}
      <TrendPlot
        data={data}
        label={names[metric]}
        labels={labels}
        number={number}
        statusLabels={statusLabels}
      />
    </section>
  );
}
