// 把三个来源拼成页面要的那一份 JSON：网关汇总、网关明细（搜索 / MCP）、账本（生图）。
// 纯函数尽量导出，方便 test/ 里直接测。
import { gatewayBase, ledgerPath, providersPath } from "./config.mjs";
import { usageSummary, usageRows } from "./gateway.mjs";
import { imageGenerations } from "./ledger.mjs";
import { maskKey, keyTail } from "./mask.mjs";
import { readFile } from "node:fs/promises";

export const PERIODS = ["today", "7d", "30d"];

// 渠道显示名：magpie 在 req 里已经给了（"Keenable (magpie-websearch)"），
// 没有时退回按 id 猜。
const CHANNEL_NAMES = {
  "magpie-websearch:keenable": "Keenable",
  "magpie-websearch:anysearch": "AnySearch",
  "magpie-websearch:bocha": "Bocha",
  "magpie-websearch:jina": "Jina",
  "magpie-websearch:kagi": "Kagi",
  "magpie-websearch:linkup": "Linkup",
  "magpie-websearch:metaso": "Metaso",
  "magpie-websearch:moonshot": "Moonshot",
  "magpie-websearch:ollama": "Ollama",
  "magpie-websearch:parallel": "Parallel",
  "magpie-websearch:perplexity": "Perplexity",
  "magpie-websearch:querit": "Querit",
  "magpie-websearch:serpapi": "SerpApi",
  "magpie-websearch:serper": "Serper",
  "magpie-websearch:tinyfish": "TinyFish",
  "magpie-websearch:zai": "Z.ai",
  "magpie-websearch:zhipu": "Zhipu",
  tavily: "Tavily",
  brave: "Brave",
  exa: "Exa",
  firecrawl: "Firecrawl",
  you: "You.com",
  deepseek: "DeepSeek",
  volcengine: "Volcengine",
  wsa: "WSA",
  searxng: "SearXNG",
};

export function channelIdOf(row) {
  const id = String(row?.providerKeyId || "").trim();
  if (id) return id.split(/\s+/)[0];
  return String(row?.req || "?").replace(/\s*\(.*\)\s*$/, "") || "?";
}

export function channelNameOf(row, id) {
  const req = String(row?.req || "").replace(/\s*\(.*\)\s*$/, "").trim();
  if (req) return req;
  if (CHANNEL_NAMES[id]) return CHANNEL_NAMES[id];
  const bare = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
  return bare ? bare[0].toUpperCase() + bare.slice(1) : id;
}

export function failedRow(row) {
  if (row?.err) return true;
  const status = Number(row?.status);
  return Number.isFinite(status) && status >= 400;
}

// 搜索：分两类。
//   ① 走渠道的（有 providerKeyId）：按渠道 → key 聚合，这才是有 key 的那部分；
//   ② 模型自带的搜索（provider 自己的 web search，没有 key）：按模型聚合，
//      单独列一组，免得被当成「渠道」。
export function aggregateSearch(rows) {
  const channels = new Map();
  const native = new Map();
  let nativeTotal = 0;
  for (const r of rows) {
    const id = String(r.providerKeyId || "").trim();
    const ms = Number(r.ms) || 0;
    const failed = failedRow(r);
    const t = String(r.t || "");

    if (!id) {
      nativeTotal += 1;
      const name = String(r.model || r.req || "(未知模型)");
      const providerName = String(r.providerName || r.provider || "");
      const k = `${providerName}|${name}`;
      let n = native.get(k);
      if (!n) {
        n = { name, providerName, calls: 0, failed: 0, msSum: 0, msN: 0, last: "" };
        native.set(k, n);
      }
      n.calls += 1;
      if (failed) n.failed += 1;
      if (ms > 0) {
        n.msSum += ms;
        n.msN += 1;
      }
      if (t && (!n.last || t > n.last)) n.last = t;
      continue;
    }

    // 渠道 id 是 providerKeyId 去掉尾巴上的 key 指纹
    const cid = channelIdOf(r);
    let ch = channels.get(cid);
    if (!ch) {
      ch = { id: cid, name: channelNameOf(r, cid), calls: 0, failed: 0, keys: new Map() };
      channels.set(cid, ch);
    }
    const keyName = String(r.providerKeyName || "").trim() || "(未记录 key)";
    let k = ch.keys.get(keyName);
    if (!k) {
      k = { key: keyName, tail: keyTail(keyName), calls: 0, failed: 0, msSum: 0, msN: 0, last: "", first: "" };
      ch.keys.set(keyName, k);
    }
    k.calls += 1;
    ch.calls += 1;
    if (failed) {
      k.failed += 1;
      ch.failed += 1;
    }
    if (ms > 0) {
      k.msSum += ms;
      k.msN += 1;
    }
    if (t && (!k.last || t > k.last)) k.last = t;
    if (t && (!k.first || t < k.first)) k.first = t;
  }

  return {
    channels: [...channels.values()].map((ch) => ({
      ...ch,
      keys: [...ch.keys.values()].map((k) => ({
        key: k.key,
        tail: k.tail,
        calls: k.calls,
        failed: k.failed,
        avgMs: k.msN ? Math.round(k.msSum / k.msN) : 0,
        last: k.last,
        configured: false,
      })),
    })),
    native: {
      total: nativeTotal,
      models: [...native.values()]
        .map((n) => ({
          name: n.name,
          providerName: n.providerName,
          calls: n.calls,
          failed: n.failed,
          avgMs: n.msN ? Math.round(n.msSum / n.msN) : 0,
          last: n.last,
        }))
        .sort((a, b) => b.calls - a.calls),
    },
  };
}

// 配置里写了但一次没用过的渠道与 key，也列出来（置灰），
// 这样「哪把 key 在干活」一眼可见。
export function mergeConfigured(channels, configured) {
  const byId = new Map(channels.map((c) => [c.id, c]));
  for (const conf of configured) {
    let ch = byId.get(conf.id);
    if (!ch) {
      ch = { id: conf.id, name: conf.name, calls: 0, failed: 0, keys: [] };
      byId.set(conf.id, ch);
    }
    const usedTails = new Set(ch.keys.map((k) => String(k.tail).toLowerCase()));
    for (const key of conf.keys) {
      const tail = keyTail(key);
      if (usedTails.has(tail.toLowerCase())) continue;
      ch.keys.push({ key, tail, calls: 0, failed: 0, avgMs: 0, last: "", configured: true });
    }
  }
  return [...byId.values()].sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

// providers.json 的 searches[]：{ vendor, key }，key 可能是逗号分隔的多把。
export function configuredSearches(json) {
  const list = Array.isArray(json?.searches) ? json.searches : [];
  return list.map((s) => {
    const id = String(s?.vendor || "").trim();
    const keys = String(s?.key || "")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean)
      .map(maskKey);
    return { id, name: CHANNEL_NAMES[id] || (id.includes(":") ? id.slice(id.indexOf(":") + 1) : id), keys };
  });
}

// MCP：按服务器（host）→ 工具（req）聚合。status 在 MCP 行上是 0，失败看 err。
export function aggregateMcp(rows) {
  const servers = new Map();
  for (const r of rows) {
    const host = String(r.host || "(未知服务器)");
    let s = servers.get(host);
    if (!s) {
      s = { host, calls: 0, failed: 0, msSum: 0, msN: 0, tools: new Map() };
      servers.set(host, s);
    }
    const tool = String(r.req || "(未知工具)");
    let t = s.tools.get(tool);
    if (!t) {
      t = { name: tool, calls: 0, failed: 0, msSum: 0, msN: 0 };
      s.tools.set(tool, t);
    }
    const failed = failedRow(r);
    const ms = Number(r.ms) || 0;
    s.calls += 1;
    t.calls += 1;
    if (failed) {
      s.failed += 1;
      t.failed += 1;
    }
    if (ms > 0) {
      s.msSum += ms;
      s.msN += 1;
      t.msSum += ms;
      t.msN += 1;
    }
  }
  return [...servers.values()]
    .map((s) => ({
      host: s.host,
      calls: s.calls,
      failed: s.failed,
      avgMs: s.msN ? Math.round(s.msSum / s.msN) : 0,
      tools: [...s.tools.values()]
        .map((t) => ({ name: t.name, calls: t.calls, failed: t.failed, avgMs: t.msN ? Math.round(t.msSum / t.msN) : 0 }))
        .sort((a, b) => b.calls - a.calls),
    }))
    .sort((a, b) => b.calls - a.calls);
}

// 生图：账本里 operation=generate_content 的行，按模型与日期聚合。
export function aggregateImages(rows, win) {
  const models = new Map();
  const daily = new Map();
  let total = 0;
  let failed = 0;
  let msSum = 0;
  let msN = 0;
  for (const r of rows) {
    const at = Date.parse(r.t || "");
    if (!Number.isFinite(at) || at < win.from || at > win.to) continue;
    total += 1;
    const bad = Boolean(r.err) || (Number(r.status) >= 400 && Number(r.status) !== 0);
    if (bad) failed += 1;
    const ms = Number(r.ms) || 0;
    if (ms > 0) {
      msSum += ms;
      msN += 1;
    }
    const model = r.model || "(未知模型)";
    const m = models.get(model) || { model, calls: 0, failed: 0, msSum: 0, msN: 0 };
    m.calls += 1;
    if (bad) m.failed += 1;
    if (ms > 0) {
      m.msSum += ms;
      m.msN += 1;
    }
    models.set(model, m);
    const day = String(r.t).slice(0, 10);
    daily.set(day, (daily.get(day) || 0) + 1);
  }
  return {
    total,
    failed,
    avgMs: msN ? Math.round(msSum / msN) : 0,
    models: [...models.values()]
      .map((m) => ({ model: m.model, calls: m.calls, failed: m.failed, avgMs: m.msN ? Math.round(m.msSum / m.msN) : 0 }))
      .sort((a, b) => b.calls - a.calls),
    daily: [...daily.entries()].map(([date, calls]) => ({ date, calls })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

// 周期窗口：优先用网关给的 since（magpie 自己怎么算 7 天 / 30 天），
// 拿不到时按本地时间推。
export function windowOf(period, since, now = Date.now()) {
  const t = since ? Date.parse(since) : NaN;
  if (Number.isFinite(t)) return { from: t, to: now };
  if (period === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return { from: d.getTime(), to: now };
  }
  const days = period === "7d" ? 7 : 30;
  return { from: now - days * 86400_000, to: now };
}

// 同一模型走同一供应商的多个账号时，网关给的是多行（id 带 @ 账号）。
// 页面按「模型 + 供应商」合并，账号/供应商的拆分明细在供应商页。
export function mergeModels(list, providerNames = new Map()) {
  const by = new Map();
  for (const m of Array.isArray(list) ? list : []) {
    const provider = String(m?.provider || "");
    const name = String(m?.model || m?.id || "?");
    const key = `${provider}|${name}`;
    const one = by.get(key) || {
      name,
      provider,
      providerName: providerNames.get(provider) || provider || "",
      calls: 0,
      errors: 0,
      input: 0,
      output: 0,
      cost: 0,
    };
    one.calls += Number(m?.calls) || 0;
    one.errors += Number(m?.errors) || 0;
    one.input += Number(m?.input) || 0;
    one.output += Number(m?.output) || 0;
    one.cost += Number(m?.cost) || 0;
    by.set(key, one);
  }
  return [...by.values()].sort((a, b) => b.cost - a.cost || b.calls - a.calls || a.name.localeCompare(b.name));
}

function normalizePeriod(period) {
  return PERIODS.includes(period) ? period : "today";
}

// 一次完整的数据装配。任何一路失败都降级，不抛给页面。
export async function buildUsage({ period = "today", dir, base, now = Date.now() } = {}) {
  const p = normalizePeriod(period);
  const warnings = [];
  const gateway = base || (await gatewayBase(dir));

  const [summaryRes, searchRes, mcpRes, imageRes] = await Promise.allSettled([
    usageSummary(gateway, p),
    usageRows(gateway, p, "kind:web_search"),
    usageRows(gateway, p, "kind:mcp"),
    imageGenerations(ledgerPath(dir)),
  ]);

  let summary = null;
  if (summaryRes.status === "fulfilled") summary = summaryRes.value;
  else warnings.push(`用量汇总读不到：${summaryRes.reason?.message || summaryRes.reason}`);

  let search = { rows: [], total: 0, complete: true };
  if (searchRes.status === "fulfilled") search = searchRes.value;
  else warnings.push(`搜索明细读不到：${searchRes.reason?.message || searchRes.reason}`);
  if (search.complete === false) warnings.push("搜索明细太多，只统计了前 12000 条");

  let mcp = { rows: [], total: 0, complete: true };
  if (mcpRes.status === "fulfilled") mcp = mcpRes.value;
  else warnings.push(`MCP 明细读不到：${mcpRes.reason?.message || mcpRes.reason}`);
  if (mcp.complete === false) warnings.push("MCP 明细太多，只统计了前 12000 条");

  let images = { rows: [], error: "" };
  if (imageRes.status === "fulfilled") images = imageRes.value;
  else warnings.push(`账本读不到：${imageRes.reason?.message || imageRes.reason}`);
  if (images.error) warnings.push(images.error);

  let configured = [];
  try {
    configured = configuredSearches(JSON.parse(await readFile(providersPath(dir), "utf8")));
  } catch {
    /* 没有 providers.json 就不列未使用的渠道 */
  }

  const since = summary?.since || "";
  const win = windowOf(p, since, now);
  const providers = Array.isArray(summary?.providers) ? summary.providers : [];
  const providerNames = new Map(providers.map((x) => [x.id, x.name || x.id]));
  const keyCounts = new Map();
  for (const k of Array.isArray(summary?.providerKeys) ? summary.providerKeys : []) {
    keyCounts.set(k.provider, (keyCounts.get(k.provider) || 0) + 1);
  }

  const searchAgg = aggregateSearch(search.rows);
  const channels = mergeConfigured(searchAgg.channels, configured);
  const mcpAgg = aggregateMcp(mcp.rows);
  const imageAgg = aggregateImages(images.rows, win);

  return {
    ok: warnings.length === 0,
    generatedAt: new Date(now).toISOString(),
    period: p,
    since,
    bucket: summary?.bucket || "",
    gateway,
    totals: {
      calls: Number(summary?.calls) || 0,
      errors: Number(summary?.errors) || 0,
      input: Number(summary?.input) || 0,
      output: Number(summary?.output) || 0,
      cacheRead: Number(summary?.cache_read) || 0,
      cacheWrite: Number(summary?.cache_write) || 0,
      reasoning: Number(summary?.reasoning) || 0,
      cost: Number(summary?.cost) || 0,
      unpriced: Number(summary?.unpriced) || 0,
    },
    series: (Array.isArray(summary?.series) ? summary.series : []).map((s) => ({
      label: String(s.label ?? ""),
      calls: Number(s.calls) || 0,
      cost: Number(s.cost) || 0,
      errors: Number(s.errors) || 0,
    })),
    counts: {
      search: search.total || search.rows.length,
      mcp: mcp.total || mcp.rows.length,
      image: imageAgg.total,
    },
    // 网关的 models 是按「模型 + 账号」拆开的（id 里带 @ 账号），
    // 同一模型会因此出现好几行。这里按「模型 + 供应商」合并，账号维度留在供应商页。
    models: mergeModels(summary?.models, providerNames),
    providers: providers
      .map((x) => ({
        id: x.id,
        name: x.name || x.id,
        calls: Number(x.calls) || 0,
        errors: Number(x.errors) || 0,
        input: Number(x.input) || 0,
        output: Number(x.output) || 0,
        cost: Number(x.cost) || 0,
        keys: keyCounts.get(x.id) || 0,
      }))
      .sort((a, b) => b.calls - a.calls),
    search: { total: search.total || search.rows.length, channels, native: searchAgg.native },
    mcp: { total: mcp.total || mcp.rows.length, servers: mcpAgg },
    image: imageAgg,
    warnings,
  };
}
