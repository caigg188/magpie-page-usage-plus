import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// ui/view.js 是 classic script（挂在 globalThis 上），与页面里加载方式一致：
// 在隔离上下文里跑一遍，再取出来测。
const src = readFileSync(new URL("../ui/view.js", import.meta.url), "utf8");
const ctx = vm.createContext({});
vm.runInContext(src, ctx);
const V = ctx.UsagePlusView;

// view.js 在另一个 realm 里跑，它返回的数组/对象原型与本文件不同：
// 比较前先过一遍 JSON，deepStrictEqual 才认。
const plain = (x) => JSON.parse(JSON.stringify(x));

const data = {
  period: "today",
  since: "2026-12-04T00:00:00+08:00",
  totals: { calls: 2082, errors: 8, input: 1200000, output: 300000, cacheRead: 162000000, cost: 122.08 },
  counts: { search: 205, mcp: 563, image: 392 },
  series: [
    { label: "10", calls: 10 },
    { label: "11", calls: 20 },
  ],
  models: [{ name: "gpt-6.2-astra", providerName: "ChatGPT", calls: 100, input: 1000, output: 500, cost: 12.5, errors: 1 }],
  agents: [
    { id: "codex", name: "Codex", calls: 900, input: 1000, output: 500, cost: 100, errors: 2 },
    { id: "dsh", name: "DeepSeek Harness", calls: 200, input: 400, output: 100, cost: 10, errors: 0 },
  ],
  providers: [{ id: "aj", name: "Aj 生图", calls: 203, errors: 189, input: 0, output: 0, cost: 0, keys: 1 }],
  search: {
    total: 109,
    native: {
      total: 106,
      models: [{ name: "gpt-6.2-astra", providerName: "ChatGPT", calls: 106, failed: 0, avgMs: 0, last: "2026-12-04T15:15:05+08:00" }],
    },
    channels: [
      {
        id: "magpie-websearch:keenable",
        name: "Keenable",
        calls: 3,
        keys: [{ key: "keen…0001", calls: 3, failed: 0, avgMs: 1257, last: "2026-12-04T15:01:58+08:00", configured: false }],
      },
      { id: "deepseek", name: "DeepSeek", calls: 0, keys: [{ key: "sk-d…3333", calls: 0, failed: 0, avgMs: 0, last: "", configured: true }] },
    ],
  },
  mcp: {
    total: 2,
    servers: [{ host: "magpie-web-search", calls: 2, failed: 0, avgMs: 1000, tools: [{ name: "web_search", calls: 2, failed: 0, avgMs: 1000 }] }],
  },
  image: {
    total: 2,
    failed: 1,
    avgMs: 35000,
    models: [{ model: "gpt-image-2.6", provider: "aj", providerName: "Aj 生图", calls: 2, failed: 1, avgMs: 35000 }],
    daily: [{ date: "2026-12-04", calls: 2 }],
  },
};

test("数字格式", () => {
  assert.equal(V.count(1234), "1,234");
  assert.equal(V.count(1234567), "1.23M");
  assert.equal(V.count(123456789), "123.5M");
  assert.equal(V.money(0), "$0");
  assert.equal(V.money(0.004), "<$0.01");
  assert.equal(V.money(122.0812), "$122.08");
  assert.equal(V.ms(860), "860ms");
  assert.equal(V.ms(2942), "2.9s");
  assert.equal(V.ms(125000), "2m05s");
  assert.equal(V.pct(1, 4), "25%");
  assert.equal(V.pct(1, 2922), "0.03%");
  assert.equal(V.pct(1, 50_000), "<0.01%");
});

test("界面和插件清单使用同一套中英文名称", () => {
  const { name, magpie } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(name, "magpie-page-usage-plus");
  assert.equal(magpie.name, "用量速览Pro");
  assert.equal(magpie.page.title, name);
  for (const lang of ["zh", "zh-TW"]) {
    assert.equal(magpie.page.titles[lang], magpie.name);
    assert.equal(V.text(lang).title, magpie.name);
  }
  assert.equal(V.text("zh").dataUpdated, "更新于");
  assert.equal(V.text("en").title, name);
  assert.equal(V.text("ja").title, name);
});

test("磁贴按调用、Token、费用、耗时排列，调用结果不把取消记作成功或失败", () => {
  const tiles = V.tiles({
    ...data,
    totals: { ...data.totals, canceled: 2 },
    timing: { durationMs: 188_280_000, fastest: 214.8, slowest: 12.6, average: 86.44 },
  }, "zh");
  assert.deepEqual(plain(tiles.map(({ key }) => key)), ["calls", "tokens", "cost", "timing"]);
  const [calls, tokens, , timing] = tiles;
  assert.equal(calls.value, "2,082");
  assert.deepEqual(plain(calls.readings.map(({ label, value }) => [label, value])), [["成功", "2,072"], ["失败", "8"]]);
  assert.equal(calls.note, "取消 2 次");
  assert.ok(tokens.sub.includes("输入"));
  assert.equal(timing.value, "52 小时 18 分");
  assert.deepEqual(plain(timing.readings.map(({ value }) => value)), ["214.8", "12.6", "86.4"]);
  assert.equal(V.tiles(data, "zh")[3].value, "—");
});

test("环比使用同一周期的基数，Token 忽略缓存读，零基数和过期基数留空", () => {
  const fixture = {
    ...data,
    totals: { calls: 110, input: 60, output: 20, cacheRead: 1000 },
    comparison: { since: data.since, from: "2026-12-03", to: "2026-12-03", calls: 100, tokens: 100 },
  };
  const [calls, tokens, cost, timing] = V.tiles(fixture, "zh");
  assert.deepEqual(plain(calls.comparison), {
    label: "较昨日", value: "+10%", direction: "increase", dates: "2026-12-03",
  });
  assert.equal(tokens.comparison.value, "-20%");
  assert.equal(tokens.comparison.direction, "decrease");
  assert.equal(cost.comparison, undefined);
  assert.equal(timing.comparison, undefined);

  const identical = { ...fixture, comparison: { ...fixture.comparison, calls: 110, tokens: 0 } };
  const [flat, noBaseline] = V.tiles({ ...identical, period: "7d" }, "zh");
  assert.equal(flat.comparison.label, "较上周");
  assert.equal(flat.comparison.value, "0%");
  assert.equal(flat.comparison.direction, "");
  assert.equal(noBaseline.comparison.value, "—");
  const stale = V.tiles({ ...fixture, period: "30d", since: "2026-12-05T00:00:00+08:00" }, "zh")[0];
  assert.equal(stale.comparison.label, "较上月");
  assert.equal(stale.comparison.value, "—");
  assert.equal(stale.comparison.direction, "");
});

test("类目卡给出占调用总数的比例", () => {
  const kinds = V.kinds(data, "zh");
  assert.deepEqual(plain(kinds.map((k) => k.key)), ["search", "mcp", "image"]);
  assert.equal(kinds[0].value, "205");
  assert.equal(kinds[0].sub, "10% 的调用");
});

test("时序柱按最大值归一", () => {
  const { bars, labels } = V.bars(data);
  assert.equal(bars.length, 2);
  assert.equal(bars[1].h, 1);
  assert.equal(bars[0].h, 0.5);
  assert.deepEqual(plain(labels), ["10", "11"]);
});

test("趋势可按请求或输入加输出绘图，未知 Token 与零区分", () => {
  const overview = { series: [
    { calls: 12, input: 5, output: 5, cacheRead: 10000 },
    { calls: 2, input: 15, output: 10, cacheRead: 0 },
    { calls: 4, input: 3, output: null },
    { calls: 0, input: 0, output: 0 },
  ] };
  const calls = V.bars(overview, "zh", "calls").bars;
  const tokens = V.bars(overview, "zh", "tokens").bars;
  assert.deepEqual(plain(calls.map(({ value }) => value)), [12, 2, 4, 0]);
  assert.deepEqual(plain(tokens.map(({ value }) => value)), [10, 25, null, 0]);
  assert.deepEqual(plain(tokens.map(({ h }) => h)), [0.4, 1, 0, 0]);
  assert.equal(tokens[0].tokens[2].value, "10K");
});

test("费用在汇总与供应商模式下使用对应币种，并从美元换算一次", () => {
  const fixture = {
    ...data,
    totals: { cost: 2 },
    series: [{ label: "10", cost: 2 }],
    models: [
      { provider: "cn", name: "a", cost: 2 },
      { provider: "us", name: "b", cost: 2 },
    ],
    providers: [{ id: "cn", name: "CNY", cost: 2 }],
    billing: { currency: "provider", totalCurrency: "usd", rate: 7, yuanProviders: ["cn"] },
  };
  assert.equal(V.tiles(fixture, "zh")[2].value, "$2.00");
  assert.equal(V.bars(fixture, "zh").bars[0].details[1].value, "$2.00");
  assert.deepEqual(plain(V.table(fixture, "models", "zh").rows.map((row) => row.cells[3].text)), ["¥14.00", "$2.00"]);
  assert.equal(V.table(fixture, "providers", "zh").rows[0].cells[3].text, "¥14.00");
  fixture.billing.totalCurrency = "cny";
  assert.equal(V.tiles(fixture, "zh")[2].value, "¥14.00");
  assert.equal(V.table(fixture, "agents", "zh").rows[0].cells[3].text, "¥700.00");
  fixture.billing.currency = "cny";
  assert.equal(V.bars(fixture, "zh").bars[0].details[1].value, "¥14.00");
  assert.equal(V.table(fixture, "models", "zh").rows[1].cells[3].text, "¥14.00");
});

test("趋势详情按 Magpie 的日期和本地小时显示精确调用数、费用和零值", () => {
  const { bars, labels, start } = V.bars({
    bucket: "hour",
    since: "2026-12-07T00:00:00+08:00",
    series: [
      { time: "2026-12-07T00:00:00+08:00", label: "00", calls: 0, cost: 0, errors: 0, input: 0, output: 0, cacheRead: 0 },
      { time: "2026-12-07T01:00:00+08:00", label: "01", calls: 1234567, cost: 0.000008073, errors: 1, input: 1500, output: 250, cacheRead: 8000, cacheUnknownCalls: 2 },
      { time: "2026-12-07T02:00:00+08:00", label: "02", cost: 5.581155930000005, input: 50, output: null },
    ],
  }, "zh");
  assert.deepEqual(plain(labels), ["00:00", "01:00", "02:00"]);
  assert.equal(start, "12月7日");
  assert.equal(bars[0].title, "2026年12月7日 · 00:00 · 调用 0 · 费用 $0 · 错误 0 · 输入 0 · 输出 0 · 缓存命中 0 · 总 Token 0");
  assert.deepEqual(plain(bars[1].details.map(({ value }) => value)), ["1,234,567", "$0.000008073", "1"]);
  assert.equal(bars[2].details[1].value, "$5.5812");
  assert.deepEqual(plain(bars[1].tokens.map(({ value }) => value)), ["1.5K", "250", "8K", "1.75K"]);
  assert.equal(bars[1].note, "部分调用未报告缓存");
  assert.deepEqual(plain(bars[2].tokens.map(({ value }) => value)), ["50", "—", "—", "—"]);
});

test("悬浮 Token 使用 K、M、B 并保留零和单位边界", () => {
  const { bars } = V.bars({ series: [
    { input: 999, output: 1, cacheRead: 999_999 },
    { input: 2_129_134, output: 478_798, cacheRead: 1_234_567_890 },
  ] }, "zh");
  assert.deepEqual(plain(bars[0].tokens.map(({ value }) => value)), ["999", "1", "1M", "1K"]);
  assert.deepEqual(plain(bars[1].tokens.map(({ value }) => value)), ["2.13M", "478.8K", "1.23B", "2.61M"]);
});

test("日桶用本地化日期且保留年份，重复小时用偏移区分", () => {
  const { bars, labels } = V.bars({
    bucket: "day",
    series: [{ time: "2027-01-01T00:00:00+08:00", label: "Jan 1", calls: 1 }],
  }, "en");
  assert.deepEqual(plain(labels), ["Jan 1"]);
  assert.equal(bars[0].period, "Jan 1, 2027");

  const repeated = V.bars({
    bucket: "hour",
    series: [
      { time: "2026-11-01T01:00:00-04:00" },
      { time: "2026-11-01T01:00:00-05:00" },
    ],
  }, "en");
  assert.match(repeated.bars[0].period, /01:00 \(UTC-04:00\)$/);
  assert.match(repeated.bars[1].period, /01:00 \(UTC-05:00\)$/);
});

test("搜索表：模型自带搜索在前，渠道分组在后，未使用的 key 置灰", () => {
  const spec = V.table(data, "search", "zh");
  assert.equal(spec.columns.length, 5);
  const groups = spec.rows.filter((r) => r.group);
  assert.deepEqual(plain(groups.map((g) => g.group)), [
    "模型自带搜索 · 106 次 · 不经渠道",
    "Keenable · 3 次",
    "DeepSeek · 0 次 · 未使用",
  ]);
  const unused = spec.rows.filter((r) => r.cells && r.cells[0].muted);
  assert.equal(unused.length, 1);
  assert.equal(unused[0].cells[0].text, "sk-d…3333");
});

test("生图与 MCP 表", () => {
  const img = V.table(data, "image", "zh");
  assert.equal(img.rows[0].cells[0].text, "gpt-image-2.6");
  assert.equal(img.rows[0].cells[1].text, "Aj 生图", "生图表要说明走的是哪个渠道");
  assert.equal(img.rows[0].cells[3].bad, true);
  const mcp = V.table(data, "mcp", "zh");
  assert.equal(mcp.rows[0].group, "magpie-web-search · 2 次");
  assert.equal(mcp.rows[1].cells[0].text, "web_search");
});

test("空数据给空态文案而不是空表", () => {
  const spec = V.table({ models: [] }, "models", "zh");
  assert.equal(spec.rows.length, 0);
  assert.equal(spec.empty, "这段时间没有数据。");
});

test("用量表末列给出两位小数的成功率和失败次数", () => {
  const models = V.table({
    models: [
      { name: "partial", calls: 4928, errors: 14 },
      { name: "canceled", calls: 4, canceled: 1 },
      { name: "full", calls: 10 },
      { name: "empty", calls: 0 },
    ],
  }, "models", "zh");
  assert.equal(models.columns.at(-1).label, "成功率");
  assert.deepEqual(plain(models.rows.map(({ cells }) => {
    const { text, sub } = cells.at(-1);
    return [text, sub];
  })), [["99.72%", "失败 14 次"], ["75.00%", "失败 0 次"], ["100.00%", "失败 0 次"], ["—", "失败 0 次"]]);
  assert.deepEqual(plain(V.table(data, "providers", "en").columns.slice(-2).map(({ label }) => label)), ["Keys", "Success rate"]);
  const agent = V.table(data, "agents", "en").rows[0].cells.at(-1);
  assert.equal(agent.text, "99.78%");
  assert.equal(agent.sub, "Failed 2");
});

test("账号页：默认收起，展开后多出模型行，key 与账号有不同副标题", () => {
  const accounts = [
    {
      id: "codex",
      name: "ChatGPT",
      calls: 10,
      nodes: [
        {
          id: "acct:a@x.com",
          kind: "account",
          label: "a@x.com",
          calls: 10,
          input: 100,
          output: 50,
          cost: 1.2,
          errors: 0,
          models: [{ name: "gpt-x", calls: 10, input: 100, output: 50, cost: 1.2, errors: 0 }],
        },
      ],
    },
    { id: "aj", name: "Aj 生图", calls: 3, nodes: [{ id: "key:56dc", kind: "key", label: "#56dc4874", calls: 3, input: 0, output: 0, cost: 0, errors: 0, models: [] }] },
  ];
  const cols = V.table({ accounts }, "accounts", "zh", new Set()).columns;
  assert.equal(cols.length, 5);
  const collapsed = V.table({ accounts }, "accounts", "zh", new Set());
  assert.equal(collapsed.rows.filter((r) => r.cells).length, 2);
  const open = V.table({ accounts }, "accounts", "zh", new Set(["codex|acct:a@x.com"]));
  const modelRows = open.rows.filter((r) => r.depth === 1);
  assert.equal(modelRows.length, 1);
  assert.equal(modelRows[0].cells[0].text, "gpt-x");
  assert.equal(modelRows[0].cells.at(-1).text, "100.00%");
  assert.equal(modelRows[0].cells.at(-1).sub, "失败 0 次");
  const keyRow = open.rows.find((r) => r.cells && r.cells[0].text === "#56dc4874");
  assert.equal(keyRow.cells[0].sub, "Key");
  assert.equal(keyRow.expandable, false);
});

test("搜索迷你柱：按最大值归一，标签稀疏", () => {
  const { bars, labels, bucket } = V.searchBars({
    period: "today",
    search: { series: [{ label: "00", calls: 1 }, { label: "01", calls: 2 }] },
  });
  assert.equal(bucket, "hour");
  assert.equal(bars[1].h, 1);
  assert.deepEqual(plain(labels), ["00", "01"]);
});

test("Tavily 额度文案：有上限、不限量、读不到", () => {
  const rows = V.quotas(
    {
      search: {
        tavily: [
          { key: "tvly…1111", known: true, used: 2, limit: 1000, plan: "Researcher" },
          { key: "tvly…2222", known: true, used: 5, unlimited: true },
          { key: "tvly…3333", known: false, err: "Tavily 返回 401" },
        ],
      },
    },
    "zh",
  );
  assert.equal(rows[0].text, "2 / 1,000");
  assert.equal(rows[0].plan, "Researcher");
  assert.equal(rows[1].text, "5 已用 · 不限量");
  assert.equal(rows[2].text, "读不到额度");
  assert.equal(rows[2].bad, true);
});

test("Agent 页保留调用量与费用数值", () => {
  const spec = V.table(data, "agents", "zh");
  assert.deepEqual(plain(spec.columns.map((c) => c.label)), ["Agent", "调用", "Token", "费用", "成功率"]);
  assert.equal(spec.rows.length, 2);
  assert.equal(spec.rows[0].cells[0].text, "Codex");
  assert.equal(spec.rows[0].cells[3].text, "$100.00");
  assert.equal(spec.rows[0].cells[1].text, "900");
});

test("明细表只有实际指标，不生成行内比例条", () => {
  for (const tab of ["models", "agents", "providers", "search", "image", "mcp"]) {
    const rows = V.table(data, tab, "zh", new Set()).rows.filter((row) => row.cells);
    assert.ok(rows.length > 0);
    assert.ok(rows.flatMap((row) => row.cells).every((cell) => !("bar" in cell)));
  }
});
