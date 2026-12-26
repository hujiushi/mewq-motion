import { expect, it } from "vite-plus/test";
import JSZip from "jszip";
import { csv, type ReportRow } from "./analyticsModel";
import { importReport } from "./importReport";

const defaults: ReportRow = {
  platform: "douyin",
  account: "My account",
  date: "2026-04-01",
  title: "",
  videoId: "",
  views: null,
  likes: null,
  comments: null,
  followers: null,
  revenue: null,
  currency: "CNY",
  status: "estimated",
};
function read(text: string) {
  return importReport(new File([text], "report.csv"), defaults);
}

it("recovers the ledger after a standards-compliant CSV round-trip including escaped text", async () => {
  const rows: ReportRow[] = [
    {
      ...defaults,
      platform: "youtube",
      account: "@author",
      videoId: "0012",
      title: '=Hello, "world"\nMoon',
      views: 0,
      revenue: 6.7891,
      currency: "USD",
      status: "paid",
    },
    { ...defaults, platform: "x", account: "-Studio", likes: 222, comments: 3, followers: -13 },
  ];
  expect(await read(csv(rows))).toEqual({ rows, invalid: [] });
});

it("maps local aliases, Chinese units, quoted commas, missing metrics, and optional day defaults", async () => {
  const result = await read(
    '\uFEFF数据报表\r\n平台,日期,作品标题,作品ID,播放量,点赞数,评论,涨粉,收益（元）,结算状态\r\n抖音,2024年2月29日,星轨,1234567890123456789,1.12万,"1,200",0,-4,￥10.13456,已结算\r\nB站,20260503,科普,BV1,2亿,10,--,9,-0.2,已到账\r\n视频号,,月球,,0,,,,,\r\n,,合计,,24000,,,,,',
  );
  expect(result.invalid).toEqual([]);
  expect(result.rows).toEqual([
    {
      ...defaults,
      date: "2024-02-29",
      title: "星轨",
      videoId: "1234567890123456789",
      views: 11200,
      likes: 1200,
      comments: 0,
      followers: -4,
      revenue: 10.1346,
      status: "settled",
    },
    {
      ...defaults,
      platform: "bilibili",
      date: "2026-05-03",
      title: "科普",
      videoId: "BV1",
      views: 200000000,
      likes: 10,
      followers: 9,
      revenue: -0.2,
      status: "paid",
    },
    { ...defaults, platform: "wechat", title: "月球", views: 0 },
  ]);
});

it("handles YouTube Studio and X fields while excluding impressions from video plays", async () => {
  const result = await read(
    "Content\tVideo title\tViews\tSubscribers\tEstimated revenue (USD)\tPlatform\nTotal\t\t9873\t38\t2\tYouTube\n vid_1 \tDemo, intro\t1.2K\t9\t$12.234\tYouTube",
  );
  expect(result.rows).toEqual([
    {
      ...defaults,
      videoId: "vid_1",
      title: "Demo, intro",
      platform: "youtube",
      views: 1200,
      followers: 9,
      currency: "USD",
      revenue: 12.234,
    },
  ]);
  const x = await read(
    "Platform;Post ID;Post text;Impressions;Video views;Replies;Likes\nTwitter;0123;Test;18300;321;8;3",
  );
  expect(x.rows[0]).toMatchObject({
    videoId: "0123",
    platform: "x",
    views: 321,
    likes: 3,
    comments: 8,
  });
  await expect(read("Date,Impressions\n2026-01-01,8")).rejects.toThrow();
});

it("identifies invalid physical lines, invalid dates and conflicting currencies without converting missing values to zero", async () => {
  const result = await read(
    'Title,Date,Views,Revenue,Currency\n"Title\nnew",2025/2/2,12,,\nOops,2026-02-29,1,,\nOops,2026-12-31,no,,\nOops,,12,$22,CNY\nOops,,,--,\nOops,,17,0.08,JPY\nOops,,1.5,,\nOops,,-1,,\nOK,,0,,',
  );
  expect(result.invalid).toEqual([4, 5, 6, 7, 8, 9, 10]);
  expect(result.rows).toHaveLength(2);
  expect(result.rows[0]).toMatchObject({
    title: "Title\nnew",
    date: "2025-02-02",
    views: 12,
    revenue: null,
  });
  expect(result.rows[1]).toMatchObject({ title: "OK", views: 0 });
  await expect(read('Title,Views\n"Oops,123')).rejects.toThrow();
});

it("decodes a GB18030 report exported on Windows", async () => {
  const bytes = Uint8Array.of(0xb2, 0xa5, 0xb7, 0xc5, 0xc1, 0xbf, 0x0a, 0x39);
  expect((await importReport(new File([bytes], "report.csv"), defaults)).rows).toEqual([
    { ...defaults, views: 9 },
  ]);
});

it("reads XLSX shared strings, inline strings, sparse cells and Excel dates without executing formulas", async () => {
  const zip = new JSZip();
  zip.file(
    "xl/workbook.xml",
    '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  );
  zip.file(
    "xl/sharedStrings.xml",
    "<sst><si><t>日期</t></si><si><t>播放数</t></si><si><t>标题</t></si></sst>",
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>45292.5</v></c><c r="C2"><f>1+2</f><v>3</v></c><c r="D2" t="inlineStr"><is><t>Wave &amp; Moon</t></is></c></row><row r="5"><c r="C5" t="inlineStr"><is><t>bad</t></is></c></row></sheetData></worksheet>',
  );
  const file = new File([await zip.generateAsync({ type: "arraybuffer" })], "Report.XLSX");
  expect(await importReport(file, defaults)).toEqual({
    rows: [{ ...defaults, date: "2024-01-01", views: 3, title: "Wave & Moon" }],
    invalid: [5],
  });
});

it("uses unambiguous currency and count units, retaining refunds and rejecting non-numeric amounts", async () => {
  const report = await read("播放量（万次）,收益（分）\n0.005,-123\n2,¥");
  expect(report.rows).toEqual([{ ...defaults, views: 50, revenue: -1.23 }]);
  expect(report.invalid).toEqual([3]);
  const foreign = await read("Revenue,Currency\n$4,HKD\n€0.23505,EUR\n-0.12345,USD");
  expect(foreign.rows.map((row) => [row.revenue, row.currency])).toEqual([
    [4, "HKD"],
    [0.2351, "EUR"],
    [-0.1235, "USD"],
  ]);
});

it("rejects oversize input instead of silently truncating a report", async () => {
  await expect(read("Views\n" + "1\n".repeat(20001))).rejects.toThrow();
});
