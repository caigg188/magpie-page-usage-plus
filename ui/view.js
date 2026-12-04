// 页面要显示什么，全部在这里算，不碰 DOM——test/ 里直接测。
// 与 @magpie-community/page-usage 的 view.js 同一种组织方式：一个 classic script，
// 挂在 globalThis.UsagePlusView 上。
(() => {
  const TEXT = {
    zh: {
      title: "用量速览Pro",
      today: "今天",
      d7: "7 天",
      d30: "30 天",
      calls: "调用",
      errors: "错误",
      tokens: "Token",
      cost: "费用",
      search: "搜索",
      mcp: "MCP",
      image: "生图",
      models: "模型",
      providers: "供应商",
      accounts: "账号",
      agents: "Agent",
      channel: "渠道",
      account: "账号",
      apiKey: "Key",
      unnamed: "(账号未标注)",
      quota: "Tavily 额度",
      quotaUsed: "已用",
      quotaUnlimited: "不限量",
      quotaUnknown: "读不到额度",
      searchTrend: "搜索趋势",
      imageTrend: "生图趋势",
      successRate: "成功率",
      ok: "成功",
      since: "起始于",
      updated: "更新于",
      ofCalls: "的调用",
      perCall: "每次",
      input: "输入",
      output: "输出",
      cacheRead: "缓存读",
      failed: "失败",
      avgMs: "平均耗时",
      last: "最近",
      key: "Key",
      keyOrModel: "Key / 模型",
      tool: "工具",
      server: "服务器",
      keys: "Key",
      empty: "这段时间没有数据。",
      emptySearch: "这段时间没有搜索。",
      nativeSearch: "模型自带搜索",
      byHour: "按小时",
      byDay: "按天",
      noChannel: "不经渠道",
      emptyMcp: "这段时间没有 MCP 调用。",
      emptyImage: "这段时间没有生图。",
      unused: "未使用",
      times: "次",
      loading: "读取中…",
      failedLoad: "读取用量失败",
      retry: "重试",
    },
    en: {
      title: "Usage Glance Pro",
      today: "Today",
      d7: "7 days",
      d30: "30 days",
      calls: "Calls",
      errors: "Errors",
      tokens: "Tokens",
      cost: "Cost",
      search: "Search",
      mcp: "MCP",
      image: "Images",
      models: "Models",
      providers: "Providers",
      accounts: "Accounts",
      agents: "Agents",
      channel: "Channel",
      account: "Account",
      apiKey: "Key",
      unnamed: "(account not recorded)",
      quota: "Tavily quota",
      quotaUsed: "used",
      quotaUnlimited: "no limit",
      quotaUnknown: "quota unavailable",
      searchTrend: "Search trend",
      imageTrend: "Image trend",
      successRate: "Success rate",
      ok: "ok",
      since: "Since",
      updated: "Updated",
      ofCalls: "of calls",
      perCall: "per call",
      input: "in",
      output: "out",
      cacheRead: "cache read",
      failed: "Failed",
      avgMs: "Avg time",
      last: "Last",
      key: "Key",
      keyOrModel: "Key / model",
      tool: "Tool",
      server: "Server",
      keys: "Keys",
      empty: "Nothing in this period.",
      emptySearch: "No searches in this period.",
      nativeSearch: "Provider-native search",
      byHour: "per hour",
      byDay: "per day",
      noChannel: "no channel",
      emptyMcp: "No MCP calls in this period.",
      emptyImage: "No images in this period.",
      unused: "unused",
      times: "calls",
      loading: "Loading…",
      failedLoad: "Couldn't read usage",
      retry: "Try again",
    },
  };

  const PERIODS = ["today", "7d", "30d"];
  const TABS = ["models", "agents", "providers", "accounts", "search", "image", "mcp"];

  function text(lang) {
    return String(lang || "").toLowerCase().startsWith("zh") ? TEXT.zh : TEXT.en;
  }

  function count(n) {
    n = Number(n) || 0;
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 1 : 2) + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M";
    if (a >= 1e5) return (n / 1e3).toFixed(0) + "K";
    return Math.round(n).toLocaleString("en-US");
  }

  function money(n) {
    n = Number(n) || 0;
    if (!n) return "$0";
    if (n < 0.01) return "<$0.01";
    return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function ms(n) {
    n = Number(n) || 0;
    if (n <= 0) return "—";
    if (n < 1000) return Math.round(n) + "ms";
    if (n < 60_000) return (n / 1000).toFixed(n < 10_000 ? 1 : 0) + "s";
    const m = Math.floor(n / 60_000);
    const s = Math.round((n % 60_000) / 1000);
    return `${m}m${String(s).padStart(2, "0")}s`;
  }

  function pct(part, whole) {
    if (!whole) return "0%";
    const p = (part / whole) * 100;
    return (p < 1 && p > 0 ? p.toFixed(1) : Math.round(p)) + "%";
  }

  // ISO → "12-04 15:01"（本地时间，窗口在哪就按哪）
  function when(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "—";
    const d = new Date(t);
    const p = (x) => String(x).padStart(2, "0");
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function sinceText(data, lang) {
    const t = text(lang);
    const d = new Date(data?.since || "");
    if (!data?.since || isNaN(d)) return "";
    const day = d.toLocaleDateString(lang || "en", { year: "numeric", month: "short", day: "numeric" });
    return `${t.since} ${day}`;
  }

  // 四个磁贴：调用、错误、Token、费用
  function tiles(data, lang) {
    const t = text(lang);
    const s = data?.totals || {};
    const calls = Number(s.calls) || 0;
    const errors = Number(s.errors) || 0;
    const input = Number(s.input) || 0;
    const output = Number(s.output) || 0;
    const cache = Number(s.cacheRead) || 0;
    const cost = Number(s.cost) || 0;
    const sub = [];
    if (input) sub.push(`${t.input} ${count(input)}`);
    if (output) sub.push(`${t.output} ${count(output)}`);
    if (cache) sub.push(`${t.cacheRead} ${count(cache)}`);
    return [
      { key: "calls", label: t.calls, value: count(calls), sub: "" },
      {
        key: "errors",
        label: t.errors,
        value: count(errors),
        sub: calls ? `${pct(errors, calls)} ${t.ofCalls}` : "",
        bad: errors > 0,
      },
      { key: "tokens", label: t.tokens, value: count(input + output), sub: sub.join(" · ") },
      { key: "cost", label: t.cost, value: money(cost), sub: calls ? `${money(cost / calls)} ${t.perCall}` : "" },
    ];
  }

  // 三个类目卡：搜索、MCP、生图（点一下切到对应页签）
  function kinds(data, lang) {
    const t = text(lang);
    const c = data?.counts || {};
    const total = Number(data?.totals?.calls) || 0;
    const one = (key, label, n) => ({
      key,
      label,
      value: count(n),
      sub: total ? pct(n, total) + " " + t.ofCalls : "",
    });
    return [one("search", t.search, c.search), one("mcp", t.mcp, c.mcp), one("image", t.image, c.image)];
  }

  // 时序柱：高度按最大值归一，标签稀疏显示
  function bars(data) {
    const series = Array.isArray(data?.series) ? data.series : [];
    const max = Math.max(1, ...series.map((s) => Number(s.calls) || 0));
    const every = series.length <= 12 ? 1 : Math.ceil(series.length / 8);
    return {
      bars: series.map((s) => ({
        h: (Number(s.calls) || 0) / max,
        calls: Number(s.calls) || 0,
        title: `${s.label} · ${count(Number(s.calls) || 0)}`,
      })),
      labels: series.map((s, i) => (i % every === 0 ? String(s.label ?? "") : "")),
    };
  }

  function bar(v, max) {
    return max > 0 ? Math.min(1, (Number(v) || 0) / max) : 0;
  }

  // 表格：{columns:[{label,num}], rows:[{group}|{cells:[{text,num,mono,muted,bad,bar,sub}]}], empty}
  function table(data, tab, lang, open) {
    const t = text(lang);
    if (tab === "models") {
      const rows = Array.isArray(data?.models) ? data.models : [];
      const max = Math.max(1, ...rows.map((r) => r.calls));
      return {
        columns: [{ label: t.models }, { label: t.calls, num: true }, { label: t.tokens, num: true }, { label: t.cost, num: true }, { label: t.errors, num: true }],
        rows: rows.map((r) => ({
          cells: [
            { text: r.name, mono: true, sub: r.providerName, bar: bar(r.calls, max) },
            { text: count(r.calls), num: true },
            { text: count((r.input || 0) + (r.output || 0)), num: true },
            { text: money(r.cost), num: true, primary: true },
            { text: count(r.errors), num: true, bad: r.errors > 0 },
          ],
        })),
        empty: t.empty,
      };
    }

    if (tab === "providers") {
      const rows = Array.isArray(data?.providers) ? data.providers : [];
      const max = Math.max(1, ...rows.map((r) => r.calls));
      return {
        columns: [{ label: t.providers }, { label: t.calls, num: true }, { label: t.tokens, num: true }, { label: t.cost, num: true }, { label: t.errors, num: true }, { label: t.keys, num: true }],
        rows: rows.map((r) => ({
          cells: [
            { text: r.name, sub: r.id, bar: bar(r.calls, max) },
            { text: count(r.calls), num: true },
            { text: count((r.input || 0) + (r.output || 0)), num: true },
            { text: money(r.cost), num: true, primary: true },
            { text: count(r.errors), num: true, bad: r.errors > 0 },
            { text: r.keys ? String(r.keys) : "—", num: true },
          ],
        })),
        empty: t.empty,
      };
    }

    if (tab === "accounts") {
      const providers = Array.isArray(data?.accounts) ? data.accounts : [];
      const opened = open && typeof open.has === "function" ? open : new Set();
      const rows = [];
      const max = Math.max(1, ...providers.flatMap((p) => p.nodes.map((n) => n.calls)));
      for (const p of providers) {
        rows.push({ group: `${p.name} · ${count(p.calls)} ${t.times}` });
        for (const n of p.nodes) {
          const key = `${p.id}|${n.id}`;
          const isOpen = opened.has(key);
          const label = n.kind === "unknown" ? t.unnamed : n.label;
          rows.push({
            key,
            expandable: n.models.length > 0,
            open: isOpen,
            cells: [
              {
                text: label,
                mono: n.kind === "key",
                sub: n.kind === "key" ? t.apiKey : n.kind === "account" ? t.account : "",
                bar: bar(n.calls, max),
              },
              { text: count(n.calls), num: true },
              { text: count((n.input || 0) + (n.output || 0)), num: true },
              { text: money(n.cost), num: true, primary: true },
              { text: count(n.errors), num: true, bad: n.errors > 0 },
            ],
          });
          if (!isOpen) continue;
          for (const m of n.models) {
            rows.push({
              depth: 1,
              cells: [
                { text: m.name, mono: true, muted: true },
                { text: count(m.calls), num: true, muted: true },
                { text: count((m.input || 0) + (m.output || 0)), num: true, muted: true },
                { text: money(m.cost), num: true, muted: true, primary: true },
                { text: count(m.errors), num: true, muted: true, bad: m.errors > 0 },
              ],
            });
          }
        }
      }
      return {
        columns: [
          { label: t.account },
          { label: t.calls, num: true },
          { label: t.tokens, num: true },
          { label: t.cost, num: true },
          { label: t.errors, num: true },
        ],
        rows,
        empty: t.empty,
      };
    }

    if (tab === "agents") {
      const list = Array.isArray(data?.agents) ? data.agents : [];
      // 有费用就按费用画条；全是免费额度时退回按调用数画。
      // 不能「这行没费用就按调用数」——那样零费用的 agent 反而把条撑满。
      const hasCost = list.some((a) => (Number(a.cost) || 0) > 0);
      const max = hasCost ? Math.max(1, ...list.map((a) => Number(a.cost) || 0)) : Math.max(1, ...list.map((a) => a.calls));
      return {
        columns: [
          { label: t.agents },
          { label: t.calls, num: true },
          { label: t.tokens, num: true },
          { label: t.cost, num: true },
          { label: t.errors, num: true },
        ],
        rows: list.map((a) => ({
          cells: [
            // 花钱多的看费用占比，费用都是 0 时退回看调用占比
            { text: a.name, sub: a.id !== a.name ? a.id : "", bar: bar(hasCost ? a.cost : a.calls, max) },
            { text: count(a.calls), num: true },
            { text: count((a.input || 0) + (a.output || 0)), num: true },
            { text: money(a.cost), num: true, primary: true },
            { text: count(a.errors), num: true, bad: a.errors > 0 },
          ],
        })),
        empty: t.empty,
      };
    }

    if (tab === "search") {
      const channels = Array.isArray(data?.search?.channels) ? data.search.channels : [];
      const native = data?.search?.native || { total: 0, models: [] };
      const nativeModels = Array.isArray(native.models) ? native.models : [];
      const rows = [];
      const max = Math.max(
        1,
        ...channels.flatMap((c) => c.keys.map((k) => k.calls)),
        ...nativeModels.map((m) => m.calls),
      );
      // 模型自带的搜索（provider 自己的 web search，没有 key）先列一组，
      // 免得被当成「渠道」——它不消耗任何搜索 API 的额度。
      if (native.total) {
        rows.push({ group: `${t.nativeSearch} · ${count(native.total)} ${t.times} · ${t.noChannel}` });
        for (const m of nativeModels) {
          rows.push({
            cells: [
              { text: m.name, mono: true, sub: m.providerName, bar: bar(m.calls, max) },
              { text: count(m.calls), num: true, primary: true },
              { text: count(m.failed), num: true, bad: m.failed > 0 },
              { text: m.avgMs ? ms(m.avgMs) : "—", num: true },
              { text: m.last ? when(m.last) : "—", num: true },
            ],
          });
        }
      }
      for (const ch of channels) {
        const unused = !ch.calls;
        rows.push({ group: `${ch.name} · ${count(ch.calls)} ${t.times}${unused ? " · " + t.unused : ""}`, muted: unused });
        for (const k of ch.keys) {
          rows.push({
            muted: k.configured,
            cells: [
              { text: k.key, mono: true, muted: k.configured, bar: bar(k.calls, max) },
              { text: count(k.calls), num: true, muted: k.configured, primary: !k.configured },
              { text: count(k.failed), num: true, bad: k.failed > 0 },
              { text: k.calls ? ms(k.avgMs) : "—", num: true, muted: k.configured },
              { text: k.last ? when(k.last) : "—", num: true, muted: k.configured },
            ],
          });
        }
      }
      return {
        columns: [{ label: t.keyOrModel }, { label: t.calls, num: true }, { label: t.failed, num: true }, { label: t.avgMs, num: true }, { label: t.last, num: true }],
        rows,
        empty: t.emptySearch,
      };
    }

    if (tab === "image") {
      const img = data?.image || {};
      const rows = Array.isArray(img.models) ? img.models : [];
      const max = Math.max(1, ...rows.map((r) => r.calls));
      return {
        columns: [
          { label: t.models },
          { label: t.channel },
          { label: t.calls, num: true },
          { label: t.failed, num: true },
          { label: t.avgMs, num: true },
        ],
        rows: rows.map((r) => ({
          cells: [
            { text: r.model, mono: true, bar: bar(r.calls, max) },
            { text: r.providerName || r.provider || "—", muted: !r.providerName },
            { text: count(r.calls), num: true, primary: true },
            { text: count(r.failed), num: true, bad: r.failed > 0 },
            { text: ms(r.avgMs), num: true },
          ],
        })),
        empty: t.emptyImage,
      };
    }

    // mcp
    const servers = Array.isArray(data?.mcp?.servers) ? data.mcp.servers : [];
    const rows = [];
    const max = Math.max(1, ...servers.flatMap((s) => s.tools.map((x) => x.calls)));
    for (const s of servers) {
      rows.push({ group: `${s.host} · ${count(s.calls)} ${t.times}` });
      for (const tool of s.tools) {
        rows.push({
          cells: [
            { text: tool.name, mono: true, bar: bar(tool.calls, max) },
            { text: count(tool.calls), num: true, primary: true },
            { text: count(tool.failed), num: true, bad: tool.failed > 0 },
            { text: ms(tool.avgMs), num: true },
          ],
        });
      }
    }
    return {
      columns: [{ label: t.tool }, { label: t.calls, num: true }, { label: t.failed, num: true }, { label: t.avgMs, num: true }],
      rows,
      empty: t.emptyMcp,
    };
  }

  // 搜索的迷你柱：今天按小时、7/30 天按天（服务端补了空桶）
  function searchBars(data) {
    const pts = Array.isArray(data?.search?.series) ? data.search.series : [];
    const max = Math.max(1, ...pts.map((p) => Number(p.calls) || 0));
    const every = pts.length <= 12 ? 1 : Math.ceil(pts.length / 8);
    return {
      bucket: data?.period === "today" ? "hour" : "day",
      bars: pts.map((p) => ({
        h: (Number(p.calls) || 0) / max,
        calls: Number(p.calls) || 0,
        title: `${p.label} · ${count(Number(p.calls) || 0)}`,
      })),
      labels: pts.map((p, i) => (i % every === 0 ? String(p.label ?? "") : "")),
    };
  }

  // 生图的迷你柱（与搜索同一套画法）
  function imageBars(data) {
    const pts = Array.isArray(data?.image?.series) ? data.image.series : [];
    const max = Math.max(1, ...pts.map((p) => Number(p.calls) || 0));
    const every = pts.length <= 12 ? 1 : Math.ceil(pts.length / 8);
    return {
      bucket: data?.period === "today" ? "hour" : "day",
      bars: pts.map((p) => ({
        h: (Number(p.calls) || 0) / max,
        calls: Number(p.calls) || 0,
        title: `${p.label} · ${count(Number(p.calls) || 0)}`,
      })),
      labels: pts.map((p, i) => (i % every === 0 ? String(p.label ?? "") : "")),
    };
  }

  // Tavily 每把 key 的额度
  function quotas(data, lang) {
    const t = text(lang);
    const list = Array.isArray(data?.search?.tavily) ? data.search.tavily : [];
    return list.map((q) => ({
      key: q.key,
      known: Boolean(q.known),
      text: q.known
        ? q.unlimited
          ? `${q.used} ${t.quotaUsed} · ${t.quotaUnlimited}`
          : `${count(q.used)} / ${count(q.limit)}`
        : t.quotaUnknown,
      // 读的时候失败了，但手上还有上次读到的数：显示数，标一下是旧的
      stale: Boolean(q.stale) && Boolean(q.known),
      plan: q.plan || "",
      share: q.known && q.limit ? Math.min(1, q.used / q.limit) : 0,
      bad: Boolean(q.usedUp) || (!q.known && !q.stale),
      err: q.err || "",
    }));
  }

  globalThis.UsagePlusView = {
    PERIODS, TABS, text, count, money, ms, pct, when, sinceText,
    tiles, kinds, bars, table, searchBars, imageBars, quotas,
  };
})();
