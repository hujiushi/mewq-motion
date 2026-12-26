import { useGT } from "gt-react";
import { useState } from "react";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Select, SelectPopup, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import {
  currencies,
  platforms,
  statuses,
  metrics,
  mergeReport,
  isTotal,
  rowId,
  csv,
  type ReportRow,
} from "./analyticsModel";

export function useReportLabels() {
  const gt = useGT();
  return {
    platforms: {
      douyin: gt("Douyin"),
      bilibili: gt("Bilibili"),
      wechat: gt("WeChat Channels"),
      youtube: "YouTube",
      x: "X / Twitter",
    },
    statuses: { estimated: gt("Estimated"), settled: gt("Settled"), paid: gt("Paid out") },
    metrics: {
      views: gt("Views"),
      likes: gt("Likes"),
      comments: gt("Comments"),
      followers: gt("New followers"),
      revenue: gt("Revenue"),
    },
  };
}
export function Choice<K extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: K;
  options: readonly { value: K; label: string }[];
  onChange: (v: K) => void;
}) {
  return (
    <Select
      items={[...options]}
      value={value}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
      }}
    >
      <SelectTrigger aria-label={name}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function downloadReport(rows: readonly ReportRow[]) {
  const url = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = rows.length ? "MewQ-data.csv" : "MewQ-template.csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function ReportEditor({
  initial,
  mode,
  existing,
  onSave,
  onClose,
  busy,
}: {
  initial: ReportRow;
  mode: "file" | "manual" | "edit";
  existing: readonly ReportRow[];
  onSave: (rows: ReportRow[]) => Promise<boolean>;
  onClose: () => void;
  busy: boolean;
}) {
  const gt = useGT();
  const labels = useReportLabels();
  const [form, setForm] = useState(initial);
  const [file, setFile] = useState<File>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    rows: ReportRow[];
    updated: number;
    invalid: number[];
    duplicates: number;
  }>();
  const upload = mode === "file";
  const lock = working || busy;
  const patch = (data: Partial<ReportRow>) => {
    setForm({ ...form, ...data });
    setError("");
  };
  async function review() {
    if (lock) return;
    setWorking(true);
    setError("");
    try {
      const defaults = {
        ...form,
        account: form.account.trim(),
        title: form.title.trim(),
        videoId: form.videoId.trim(),
      };
      if (!defaults.account || !defaults.date || defaults.date.length !== 10) {
        setError(gt("Enter an account and date."));
        return;
      }
      const { rows, invalid } =
        upload && file
          ? await (await import("./importReport")).importReport(file, defaults)
          : { rows: [defaults], invalid: [] };
      if (!rows.length || !rows.every((row) => metrics.some((key) => row[key] !== null))) {
        setError(gt("No valid data. Check the date, headers and numeric fields."));
        return;
      }
      const merged = mode === "edit" ? { rows, updated: 1 } : mergeReport(existing, rows);
      setPreview({ ...merged, invalid, duplicates: rows.length - merged.rows.length });
    } catch {
      setError(gt("Cannot read this report. Try the CSV template or a smaller file."));
    } finally {
      setWorking(false);
    }
  }
  const title = upload
    ? gt("Import report")
    : mode === "edit"
      ? gt("Edit record")
      : gt("Add record");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !lock) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {upload
              ? gt(
                  "Import daily changes, not lifetime totals. File values override the defaults below.",
                )
              : gt("Enter daily changes. Leave the video title and ID blank for account totals.")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (preview) {
              void onSave(preview.rows).then((ok) => {
                if (!ok) setError(gt("Could not save data on this device."));
              });
            } else void review();
          }}
        >
          <DialogPanel>
            {preview ? (
              <div className="space-y-3 text-sm">
                <p className="font-medium">
                  {gt("{count} records · {updated} updates", {
                    count: preview.rows.length,
                    updated: preview.updated,
                  })}
                </p>
                {preview.updated > 0 || preview.duplicates > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {gt(
                      "Matching platform, account, date and video entries will be updated. The last supplied value wins.",
                    )}
                  </p>
                ) : null}
                {preview.invalid.length > 0 && (
                  <p className="text-xs text-destructive" role="alert">
                    {gt("Skipped {count} invalid rows, starting at row {row}.", {
                      count: preview.invalid.length,
                      row: preview.invalid[0]!,
                    })}
                  </p>
                )}
                <div className="max-h-72 divide-y divide-border overflow-auto rounded-lg border border-border">
                  {preview.rows.slice(0, 25).map((r) => (
                    <div key={rowId(r)} className="space-y-1 p-2.5 text-xs">
                      <p className="truncate font-medium">
                        {r.date} · {labels.platforms[r.platform]} · {r.account} ·{" "}
                        {isTotal(r) ? gt("Account total") : r.title || r.videoId}
                      </p>
                      <p className="text-muted-foreground">
                        {metrics
                          .filter((key) => r[key] !== null)
                          .map(
                            (key) =>
                              labels.metrics[key] +
                              " " +
                              r[key]?.toLocaleString(undefined, { maximumFractionDigits: 4 }) +
                              (key === "revenue"
                                ? " " + r.currency + " · " + labels.statuses[r.status]
                                : ""),
                          )
                          .join(" · ")}
                      </p>
                    </div>
                  ))}
                </div>
                {preview.rows.length > 25 && (
                  <p className="text-xs text-muted-foreground">
                    {gt("Preview shows the first 25 records.")}
                  </p>
                )}
              </div>
            ) : (
              <fieldset disabled={lock} className="grid min-w-0 grid-cols-2 gap-3 text-sm">
                {upload && (
                  <div className="col-span-2 space-y-2 rounded-lg border border-dashed border-border p-4">
                    <label className="grid gap-2 font-medium">
                      {["CSV", "TSV", "XLSX"].join(" / ")}
                      <Input
                        type="file"
                        accept=".csv,.tsv,.xlsx"
                        onChange={(e) => {
                          setFile(e.currentTarget.files?.[0]);
                          setError("");
                        }}
                      />
                    </label>
                    {file && <p className="truncate text-xs">{file.name}</p>}
                    <Button size="xs" variant="outline" onClick={() => downloadReport([])}>
                      {gt("Download CSV template")}
                    </Button>
                  </div>
                )}
                {mode === "edit" ? (
                  <p className="col-span-2 text-sm wrap-anywhere">
                    {labels.platforms[form.platform]} · {form.account} · {form.date} ·{" "}
                    {form.title || form.videoId || gt("Account total")}
                  </p>
                ) : (
                  <>
                    <div className="grid gap-1.5">
                      {gt("Platform")}
                      <Choice
                        name={gt("Platform")}
                        value={form.platform}
                        options={platforms.map((value) => ({
                          value,
                          label: labels.platforms[value],
                        }))}
                        onChange={(platform) =>
                          patch({
                            platform,
                            currency: platform === "youtube" || platform === "x" ? "USD" : "CNY",
                          })
                        }
                      />
                    </div>
                    <label className="grid gap-1.5">
                      {gt("Account")}
                      <Input
                        required
                        maxLength={100}
                        value={form.account}
                        onValueChange={(account) => patch({ account })}
                      />
                    </label>
                    <label className="col-span-2 grid gap-1.5">
                      {gt("Date")}
                      <Input
                        type="date"
                        required
                        min="1900-01-01"
                        max="9999-12-31"
                        value={form.date}
                        onValueChange={(date) => patch({ date })}
                      />
                    </label>
                    {!upload && (
                      <>
                        <label className="grid gap-1.5">
                          {gt("Video title")}
                          <Input
                            value={form.title}
                            maxLength={300}
                            onValueChange={(title) => patch({ title })}
                          />
                        </label>
                        <label className="grid gap-1.5">
                          {gt("Video ID")}
                          <Input
                            value={form.videoId}
                            maxLength={128}
                            onValueChange={(videoId) => patch({ videoId })}
                          />
                        </label>
                      </>
                    )}
                  </>
                )}
                {!upload &&
                  metrics.map((key) => (
                    <label key={key} className="grid gap-1.5">
                      {labels.metrics[key]}
                      <Input
                        type="number"
                        nativeInput
                        min={key === "followers" || key === "revenue" ? -1e11 : 0}
                        max={1e12}
                        step={key === "revenue" ? "0.0001" : 1}
                        defaultValue={form[key] ?? ""}
                        placeholder="–"
                        onChange={(e) =>
                          patch({
                            [key]:
                              e.currentTarget.value === "" ? null : e.currentTarget.valueAsNumber,
                          })
                        }
                      />
                    </label>
                  ))}
                <div className="grid gap-1.5">
                  {gt("Currency")}
                  <Choice
                    name={gt("Currency")}
                    value={form.currency}
                    options={currencies.map((value) => ({ value, label: value }))}
                    onChange={(currency) => patch({ currency })}
                  />
                </div>
                <div className="grid gap-1.5">
                  {gt("Revenue status")}
                  <Choice
                    name={gt("Revenue status")}
                    value={form.status}
                    options={statuses.map((value) => ({ value, label: labels.statuses[value] }))}
                    onChange={(status) => patch({ status })}
                  />
                </div>
              </fieldset>
            )}
            {error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button
              disabled={lock}
              variant="outline"
              onClick={() => {
                if (preview) {
                  setPreview(undefined);
                  setError("");
                } else onClose();
              }}
            >
              {preview ? gt("Back") : gt("Cancel")}
            </Button>
            <Button type="submit" variant="motion" disabled={lock || (upload && !file)}>
              {lock ? gt("Loading…") : preview ? gt("Save") : gt("Review data")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
