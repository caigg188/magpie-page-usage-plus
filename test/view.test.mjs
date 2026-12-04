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
});

test("语言：zh 前缀都当中文", () => {
  assert.equal(V.text("zh").title, "用量速览Pro");
  assert.equal(V.text("zh-TW").title, "用量速览Pro");
  assert.equal(V.text("en").title, "Usage Glance Pro");
  assert.equal(V.text("ja").title, "Usage Glance Pro");
});

test("磁贴四项，错误为 0 时不标红", () => {
  const tiles = V.tiles(data, "zh");
  assert.equal(tiles.length, 4);
  assert.equal(tiles[0].value, "2,082");
  assert.equal(tiles[1].bad, true);
  assert.ok(tiles[2].sub.includes("输入"));
  const clean = V.tiles({ ...data, totals: { ...data.totals, errors: 0 } }, "zh");
  assert.ok(!clean[1].bad);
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

test("Agent 页：谁花了多少，费用高的条更长", () => {
  const spec = V.table(data, "agents", "zh");
  assert.deepEqual(plain(spec.columns.map((c) => c.label)), ["Agent", "调用", "Token", "费用", "错误"]);
  assert.equal(spec.rows.length, 2);
  assert.equal(spec.rows[0].cells[0].text, "Codex");
  assert.equal(spec.rows[0].cells[3].text, "$100.00");
  assert.equal(spec.rows[0].cells[0].bar, 1);
  assert.equal(spec.rows[1].cells[0].bar, 0.1);
});

test("Agent 条：零费用的 agent 不该把条撑满", () => {
  const d = {
    agents: [
      { id: "codex", name: "Codex", calls: 100, cost: 100, errors: 0 },
      { id: "magpie", name: "magpie", calls: 400, cost: 0, errors: 0 },
    ],
  };
  const rows = V.table(d, "agents", "zh", new Set()).rows;
  assert.equal(rows[0].cells[0].bar, 1);
  assert.equal(rows[1].cells[0].bar, 0);
});
