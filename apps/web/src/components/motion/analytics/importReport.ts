import { metrics as metricKeys, type ReportRow } from "./analyticsModel";

type Column = keyof ReportRow;
type Entry = { line: number; cells: string[] };
const clean = (s: string) =>
  s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/gu, "");
const empty = (s: string) => /^(?:[-—–]{1,3}|n\/?a|null|暂无数据|暂无|无)?$/i.test(s);

function aliases<T extends string>(groups: Record<T, string>) {
  const result = new Map<string, T>();
  for (const key of Object.keys(groups) as T[]) {
    result.set(clean(key), key);
    for (const name of groups[key].split(" ")) result.set(name, key);
  }
  return result;
}

const titleHeaders =
  "标题 作品 作品标题 视频标题 作品名称 视频名称 稿件标题 推文 帖子内容 videotitle posttext tweettext contenttitle";
const keys = aliases<Column>({
  platform: "平台 来源平台 发布平台",
  account: "账号 帐号 账号名称 账号昵称 昵称 频道 channel accountname handle",
  date: "日期 时间 统计时间 数据日期 统计日期 day reportdate",
  title: titleHeaders,
  videoId:
    "视频id 作品id 稿件id 稿件编号 视频编号 作品编号 bvid bv号 aid 推文id 帖子id contentid postid tweetid itemid content video",
  views:
    "播放 播放量 播放次数 播放数 视频播放量 视频播放次数 观看次数 观看量 观看数 新增播放量 当日播放量 videoviews plays videoplays",
  likes: "点赞 点赞数 点赞量 喜欢 获赞数 获赞量 likecount",
  comments: "评论 评论量 评论数 回复数 commentsadded replies commentcount",
  followers:
    "涨粉 涨粉数 涨粉量 新增粉丝 新增粉丝数 新增关注 新增关注数 净增粉丝 净增粉丝数 粉丝增量 订阅人数 新增订阅人数 newfollowers followersgained subscribers subscribersgained follows",
  revenue:
    "收益 收入 预估收益 预计收益 预估收入 估算收入 估算收益 创作收益 创作激励 实际收益 已结算收益 已到账收益 estimatedrevenue yourestimatedrevenue earnings income",
  status: "收益状态 结算状态 收入状态 revenuestatus",
  currency: "币种 货币 货币单位 currencycode",
});
const currencies = aliases<ReportRow["currency"]>({
  CNY: "rmb 元 人民币 ¥",
  USD: "美元 美金 $ us$",
  EUR: "欧元 €",
  HKD: "港元 港币 hk$",
});
const platforms = aliases<ReportRow["platform"]>({
  douyin: "抖音 抖音号",
  bilibili: "b站 哔哩哔哩",
  youtube: "油管 yt",
  wechat: "视频号 微信视频号 wechatchannels",
  x: "twitter 推特 x(twitter) x/twitter",
});
const statuses = aliases<ReportRow["status"]>({
  estimated: "预估 预计 待结算",
  settled: "已结算 结算",
  paid: "已到账 已支付 到账",
});

function heading(value: string) {
  const label = clean(value);
  const unit = /\(([^()]+)\)$/.exec(label)?.[1];
  const key = keys.get(unit ? label.slice(0, -unit.length - 2) : label);
  if (!key || !unit) return key;
  if (key === "revenue")
    return currencies.has(unit) || unit === "分" || unit === "万元" ? key : undefined;
  return ["次", "个", "人", "万", "万次", "万人"].includes(unit) ? key : undefined;
}

function dateValue(text: string, is1904: boolean) {
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const day = Math.floor(Number(text));
    return new Date((day - (is1904 ? 24107 : 25569)) * 86400000).toISOString().slice(0, 10);
  }
  const normalized = text.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const parts =
    /^(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})日?(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      normalized,
    );
  if (!parts) return "";
  const day = parts[1] + "-" + parts[2]!.padStart(2, "0") + "-" + parts[3]!.padStart(2, "0");
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? day : "";
}

const powers = new Map([
  ["亿", 8],
  ["万", 4],
  ["k", 3],
  ["m", 6],
  ["分", -2],
]);
function numeric(text: string, header: string, money = false) {
  if (empty(text)) return null;
  const unit = /\(([^()]+)\)$/.exec(header)?.[1];
  const match =
    /^([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(亿|万|k|m)?(?:次|人|个)?$/i.exec(text);
  if (!match) return NaN;
  const suffix = match[3]?.toLowerCase() ?? unit?.[0];
  const magnitude = powers.get(suffix ?? "") ?? 0;
  const digits = match[2]!.replaceAll(",", "");
  const scaled = Number(digits + "e" + (magnitude + (money ? 4 : 0)));
  const amount = (match[1] === "-" ? -1 : 1) * (money ? Math.round(scaled) : scaled);
  return Number.isSafeInteger(amount) ? amount / (money ? 10000 : 1) : NaN;
}

function extract(data: Entry[], defaults: ReportRow, is1904 = false) {
  const index = data.slice(0, 20).findIndex((row) =>
    row.cells.some((cell) => {
      const col = heading(cell);
      return col && metricKeys.some((k) => k === col);
    }),
  );
  if (index < 0) return;
  if (data.length - index - 1 > 20000) throw new Error("Too many rows");
  const header = data[index]!.cells;
  const columns = new Map<Column, number>();
  header.forEach((field, i) => {
    const col = heading(field);
    if (col && !columns.has(col)) columns.set(col, i);
  });
  const headingFor = (key: Column) => clean(header[columns.get(key) ?? -1] ?? "");
  const moneyHeading = headingFor("revenue");
  const implicitStatus = moneyHeading.startsWith("已结算")
    ? "settled"
    : moneyHeading.startsWith("已到账")
      ? "paid"
      : /预|估|estimated/.test(moneyHeading)
        ? "estimated"
        : defaults.status;
  const moneyUnit = /\(([^()]+)\)$/.exec(moneyHeading)?.[1] ?? "";
  const impliedCurrency =
    currencies.get(moneyUnit) ?? (["分", "万元"].includes(moneyUnit) ? "CNY" : undefined);
  const rows: ReportRow[] = [];
  const invalid: number[] = [];
  for (const { line, cells } of data.slice(index + 1)) {
    const value = (key: Column) =>
      (cells[columns.get(key) ?? -1] ?? "").trim().replace(/^'(?=[=+@-])/, "");
    const get = (key: Column) => value(key).normalize("NFKC");
    const count = (key: Column) => numeric(get(key), headingFor(key));
    const title = value("title") || defaults.title;
    const videoId = value("videoId") || defaults.videoId;
    if (
      [videoId || title, value("date")].some((text) =>
        /^(?:合计|总计|汇总|total|grand total)$/i.test(text),
      )
    )
      continue;
    const account = value("account") || defaults.account;
    const platform = value("platform")
      ? platforms.get(clean(value("platform")))
      : defaults.platform;
    const status = value("status") ? statuses.get(clean(value("status"))) : implicitStatus;
    const date = dateValue(get("date") || defaults.date, is1904);
    const revenueText = get("revenue").replace(/\s+/g, "");
    const symbol =
      /^(?:us\$|hk\$|[¥$€]|cny|usd|hkd|eur|rmb)|(?:美元|元|人民币|港币|港元|欧元|cny|usd|hkd|eur)$/i.exec(
        revenueText,
      )?.[0];
    const explicit = currencies.get(clean(value("currency")));
    const marked =
      symbol === "$" && (explicit ?? impliedCurrency) === "HKD"
        ? "HKD"
        : symbol
          ? currencies.get(clean(symbol))
          : undefined;
    const currency = value("currency")
      ? explicit
      : (marked ?? impliedCurrency ?? defaults.currency);
    const revenue = numeric(
      symbol ? revenueText.replace(symbol, "") : revenueText,
      moneyHeading,
      true,
    );
    const views = count("views"),
      likes = count("likes"),
      comments = count("comments"),
      followers = count("followers");
    const metrics = [views, likes, comments, followers, revenue];
    if (
      !currency ||
      !platform ||
      !date ||
      !status ||
      !account.trim() ||
      account.length > 100 ||
      title.length > 300 ||
      videoId.length > 128 ||
      (marked && marked !== currency) ||
      (impliedCurrency && impliedCurrency !== currency) ||
      (symbol && revenue === null) ||
      metrics.every((v) => v === null) ||
      metrics.some(Number.isNaN) ||
      [views, likes, comments].some((v) => v !== null && v < 0) ||
      cells.slice(header.length).some(Boolean)
    ) {
      invalid.push(line);
      continue;
    }
    rows.push({
      date,
      account,
      title,
      videoId,
      platform,
      status,
      views,
      likes,
      comments,
      followers,
      revenue,
      currency,
    });
  }
  return { rows, invalid };
}

function delimit(text: string, separator: string) {
  const data: Entry[] = [];
  let cells: string[] = [],
    field = "",
    quoted = false,
    closed = false,
    line = 1,
    first = 1;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (ch === '"' && !closed && (quoted || !field)) {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        closed = quoted;
        quoted = !quoted;
      }
      continue;
    }
    const newline = ch === "\r" || ch === "\n";
    if (newline) {
      line++;
      if (ch === "\r" && text[i + 1] === "\n") i++;
    }
    if (quoted) {
      if (ch === undefined) throw new Error("Unclosed quote");
      field += newline ? "\n" : ch;
    } else if (ch === separator || newline || ch === undefined) {
      if (cells.length >= 1024) throw new Error("Too many columns");
      cells.push(field.trim());
      field = "";
      closed = false;
      if (ch !== separator) {
        if (cells.some(Boolean)) data.push({ line: first, cells });
        if (data.length > 20020) throw new Error("Too many rows");
        cells = [];
        first = line;
      }
    } else if (closed) {
      if (ch.trim()) throw new Error("Unexpected text after quote");
    } else field += ch;
  }
  return data;
}

function decode(bytes: ArrayBuffer) {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 2));
  if (a === 255 && b === 254) return new TextDecoder("utf-16le").decode(bytes);
  if (a === 254 && b === 255) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gb18030", { fatal: true }).decode(bytes);
  }
}

async function workbook(bytes: ArrayBuffer, defaults: ReportRow) {
  const [{ boundedArchive }, { SaxesParser }] = await Promise.all([
    import("../../files/officeArchive"),
    import("saxes"),
  ]);
  const { archive, workbook } = await boundedArchive({ type: "open", kind: "xlsx", bytes });
  if (workbook?.sheets.some((sheet) => sheet.truncated))
    throw new Error("Spreadsheet exceeds safe limits");
  const info = await archive.file("xl/workbook.xml")?.async("string");
  if (!info) throw new Error("Not a workbook");
  const is1904 = /\bdate1904=["'](?:true|1)["']/.test(info);

  // Read stored values only. Never evaluate formulas or load linked workbooks.
  const shared: string[] = [];
  const sharedXml = await archive.file("xl/sharedStrings.xml")?.async("string");
  if (sharedXml) {
    const parser = new SaxesParser({ xmlns: true });
    let value = "",
      read = false;
    parser.on("opentag", (tag) => {
      if (tag.local === "si") value = "";
      read = tag.local === "t";
    });
    parser.on("text", (text) => {
      if (read) value += text;
    });
    parser.on("closetag", (tag) => {
      read = false;
      if (tag.local === "si") shared.push(value);
    });
    parser.write(sharedXml).close();
  }
  for (const file of archive
    .file(/^xl\/worksheets\/sheet\d+\.xml$/)
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
    const data: Entry[] = [];
    const parser = new SaxesParser({ xmlns: true });
    let line = 0,
      cells: string[] = [],
      column = 0,
      value = "",
      read = false,
      lookup = false;
    parser.on("opentag", (tag) => {
      if (tag.local === "row") {
        line = Number(tag.attributes.r?.value ?? line + 1);
        column = 0;
        cells = [];
      }
      if (tag.local === "c") {
        const letters = /^[A-Z]+/.exec(tag.attributes.r?.value ?? "")?.[0];
        if (letters) column = [...letters].reduce((i, l) => i * 26 + l.charCodeAt(0) - 64, 0) - 1;
        value = "";
        lookup = tag.attributes.t?.value === "s";
      }
      read = tag.local === "v" || tag.local === "t";
    });
    parser.on("text", (chunk) => {
      if (read) value += chunk;
    });
    parser.on("closetag", (tag) => {
      read = false;
      if (tag.local === "c")
        cells[column++] = lookup && value ? (shared[Number(value)] ?? "") : value.trim();
      if (tag.local === "row" && cells.some(Boolean)) data.push({ line, cells });
      if (data.length > 20020) throw new Error("Too many rows");
    });
    parser.write(await file.async("string")).close();
    const report = extract(data, defaults, is1904);
    if (report) return report;
  }
  return undefined;
}

export async function importReport(
  file: File,
  defaults: ReportRow,
): Promise<{ rows: ReportRow[]; invalid: number[] }> {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Invalid file size");
  const bytes = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) {
    const report = await workbook(bytes, defaults);
    if (report) return report;
  } else {
    const text = decode(bytes);
    const sample = text.slice(0, 16384).split(/\r\n?|\n/, 20);
    const candidates = /\.tsv$/i.test(file.name) ? ["\t", ",", ";"] : [",", "\t", ";"];
    const score = (delimiter: string) =>
      Math.max(
        ...sample.map(
          (line) =>
            line.split(delimiter).filter((cell) => heading(cell.trim().replace(/^"|"$/g, "")))
              .length,
        ),
      );
    const separator = candidates.sort((a, b) => score(b) - score(a))[0]!;
    const report = extract(delimit(text, separator), defaults);
    if (report) return report;
  }
  throw new Error("No supported report columns");
}
