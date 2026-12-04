// 真界面的接线：读 /api/data，画磁贴、类目卡、时序柱和表格。
// 主题由带路页通过查询参数带过来（沙盒 frame 没有 localStorage，也不持久化选择）。
(() => {
  const V = globalThis.UsagePlusView;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  const state = {
    period: V.PERIODS.includes(params.get("period")) ? params.get("period") : "today",
    tab: V.TABS.includes(params.get("tab")) ? params.get("tab") : "models",
    data: null,
    busy: false,
    open: new Set(), // 账号页里展开了哪些账号/key
  };
  let lang = params.get("lang") || "zh";

  // 主题：带路页把 magpie 的 --magpie-* 值塞进 ?t=，这里原样写回 :root
  function applyTheme() {
    const dark = params.get("theme");
    if (dark === "dark" || dark === "light") {
      document.documentElement.style.colorScheme = dark === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = dark;
    }
    const raw = params.get("t");
    if (!raw) return;
    try {
      const tokens = JSON.parse(raw);
      for (const [k, v] of Object.entries(tokens || {})) {
        if (typeof v === "string" && v.trim()) document.documentElement.style.setProperty("--magpie-" + k, v);
      }
    } catch {
      /* 主题带不过来就用 CSS 里的默认值 */
    }
  }

  function words() {
    const t = V.text(lang);
    document.documentElement.lang = String(lang).toLowerCase().startsWith("zh") ? "zh" : "en";
    document.querySelectorAll("[data-t]").forEach((el) => {
      const key = el.dataset.t;
      if (t[key]) el.textContent = t[key];
    });
  }

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function paintTiles() {
    const box = $("tiles");
    box.replaceChildren(
      ...V.tiles(state.data, lang).map((tile) => {
        const d = el("div", "tile" + (tile.bad ? " bad" : ""));
        d.append(el("div", "k", tile.label), el("div", "v", tile.value));
        if (tile.sub) d.append(el("div", "s", tile.sub));
        return d;
      }),
    );
  }

  function paintKinds() {
    const box = $("kinds");
    box.replaceChildren(
      ...V.kinds(state.data, lang).map((k) => {
        const b = el("button", "kind" + (state.tab === k.key ? " on" : ""));
        b.type = "button";
        b.dataset.tab = k.key;
        b.append(el("div", "k", k.label), el("div", "v", k.value));
        if (k.sub) b.append(el("div", "s", k.sub));
        return b;
      }),
    );
  }

  function paintChart() {
    const t = V.text(lang);
    const bucket = state.data?.bucket;
    $("cap").textContent = bucket ? `${t.calls} · ${bucket === "hour" ? t.byHour : t.byDay}` : "";
    const { bars, labels } = V.bars(state.data);
    const box = $("bars");
    const axis = $("axis");
    if (!bars.length) {
      box.replaceChildren();
      axis.replaceChildren();
      return;
    }
    box.replaceChildren(
      ...bars.map((b) => {
        const col = el("i");
        col.style.height = Math.max(2, Math.round(b.h * 100)) + "%";
        col.title = b.title;
        return col;
      }),
    );
    axis.replaceChildren(...labels.map((l) => el("span", "", l)));
  }

  // 搜索页的附加块：Tavily 额度 + 搜索趋势迷你柱
  function searchExtras() {
    const t = V.text(lang);
    const box = el("div", "extras");

    const quotas = V.quotas(state.data, lang);
    if (quotas.length) {
      const card = el("section", "card");
      card.append(el("h3", "", t.quota));
      for (const q of quotas) {
        const row = el("div", "quota-row" + (q.bad ? " bad" : ""));
        row.append(el("span", "k mono", q.key), el("span", "v", q.text));
        if (q.plan) row.append(el("span", "s", q.plan + (q.stale ? " · 缓存" : "")));
        const bar = el("span", "bar");
        const fill = el("i");
        fill.style.width = Math.max(1, Math.round(q.share * 100)) + "%";
        bar.append(fill);
        row.append(bar);
        if (!q.known && q.err) row.title = q.err;
        card.append(row);
      }
      box.append(card);
    }

    const { bars, labels, bucket } = V.searchBars(state.data);
    if (bars.length) {
      const card = el("section", "card");
      card.append(el("h3", "", `${t.searchTrend} · ${bucket === "hour" ? t.byHour : t.byDay}`));
      const strip = el("div", "bars mini");
      strip.append(
        ...bars.map((b) => {
          const i = el("i");
          i.style.height = Math.max(2, Math.round(b.h * 100)) + "%";
          i.title = b.title;
          return i;
        }),
      );
      const axis = el("div", "axis mini");
      axis.append(...labels.map((l) => el("span", "", l)));
      card.append(strip, axis);
      box.append(card);
    }
    return box;
  }

  // 生图页的附加块：成功率 + 趋势
  function imageExtras() {
    const t = V.text(lang);
    const img = state.data?.image || {};
    const total = Number(img.total) || 0;
    const failed = Number(img.failed) || 0;
    const ok = Math.max(0, total - failed);
    const box = el("div", "extras");

    const card = el("section", "card");
    card.append(el("h3", "", t.successRate));
    const row = el("div", "quota-row" + (failed > total / 2 ? " bad" : ""));
    row.append(
      el("span", "k", `${V.count(ok)} ${t.ok} · ${V.count(failed)} ${t.failed}`),
      el("span", "v", total ? V.pct(ok, total) : "—"),
    );
    const bar = el("span", "bar");
    const fill = el("i");
    fill.style.width = total ? Math.max(1, Math.round((ok / total) * 100)) + "%" : "0%";
    bar.append(fill);
    row.append(bar);
    card.append(row);
    box.append(card);

    const { bars, labels, bucket } = V.imageBars(state.data);
    if (bars.length) {
      const trend = el("section", "card");
      trend.append(el("h3", "", `${t.imageTrend} · ${bucket === "hour" ? t.byHour : t.byDay}`));
      const strip = el("div", "bars mini");
      strip.append(
        ...bars.map((b) => {
          const i = el("i");
          i.style.height = Math.max(2, Math.round(b.h * 100)) + "%";
          i.title = b.title;
          return i;
        }),
      );
      const axis = el("div", "axis mini");
      axis.append(...labels.map((l) => el("span", "", l)));
      trend.append(strip, axis);
      box.append(trend);
    }
    return box;
  }

  function paintTable() {
    const spec = V.table(state.data, state.tab, lang, state.open);
    const panel = $("panel");
    const extras =
      state.tab === "search" ? searchExtras() : state.tab === "image" ? imageExtras() : null;
    if (!spec.rows.length) {
      panel.replaceChildren(...(extras ? [extras] : []), el("p", "empty", spec.empty));
      return;
    }
    const table = el("table");
    const thead = el("thead");
    const hr = el("tr");
    for (const c of spec.columns) hr.append(el("th", c.num ? "num" : "", c.label));
    thead.append(hr);
    const tbody = el("tbody");
    for (const row of spec.rows) {
      if (row.group) {
        const tr = el("tr", "group" + (row.muted ? " muted" : ""));
        const td = el("td", "", row.group);
        td.colSpan = spec.columns.length;
        tr.append(td);
        tbody.append(tr);
        continue;
      }
      const tr = el("tr");
      if (row.depth) tr.classList.add("depth1");
      if (row.muted) tr.classList.add("muted");
      if (row.expandable) {
        tr.classList.add("expandable", row.open ? "open" : "closed");
        tr.dataset.key = row.key;
        tr.tabIndex = 0;
        tr.title = row.open ? "收起" : "展开";
      }
      for (const cell of row.cells || []) {
        const td = el("td", cell.num ? "num" : "");
        if (cell.primary) td.classList.add("primary");
        if (cell.muted) td.classList.add("muted");
        if (cell.bad) td.classList.add("bad");
        const main = el("span", cell.mono ? "mono" : "", cell.text);
        td.append(main);
        if (cell.sub) td.append(el("span", "sub", cell.sub));
        if (cell.bar > 0) {
          const bar = el("span", "bar");
          const fill = el("i");
          fill.style.width = Math.max(2, Math.round(cell.bar * 100)) + "%";
          bar.append(fill);
          td.append(bar);
        }
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(thead, tbody);
    panel.replaceChildren(...(extras ? [extras] : []), table);
  }

  function paintFoot() {
    const d = state.data;
    const t = V.text(lang);
    const at = d?.generatedAt ? new Date(d.generatedAt) : null;
    const clock = at
      ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}:${String(at.getSeconds()).padStart(2, "0")}`
      : "";
    $("foot").textContent = d ? `${t.updated} ${clock} · magpie ${d.gateway || ""}` : "";
    const warn = $("warn");
    const list = Array.isArray(d?.warnings) ? d.warnings.filter(Boolean) : [];
    warn.hidden = list.length === 0;
    warn.textContent = list.join(" · ");
  }

  function paintAll() {
    $("since").textContent = V.sinceText(state.data, lang);
    $("periods").querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.period === state.period)));
    $("tabs").querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === state.tab)));
    paintTiles();
    paintKinds();
    paintChart();
    paintTable();
    paintFoot();
  }

  async function load({ refresh = false } = {}) {
    if (state.busy) return;
    state.busy = true;
    $("refresh").classList.add("spin");
    try {
      const q = new URLSearchParams({ period: state.period });
      if (refresh) q.set("refresh", "1");
      const res = await fetch(`/api/data?${q}`, { cache: "no-store" });
      const data = await res.json();
      if (data && data.error && !data.totals) throw new Error(data.error);
      state.data = data;
    } catch (err) {
      const warn = $("warn");
      warn.hidden = false;
      warn.textContent = `${V.text(lang).failedLoad}：${err?.message || err}`;
    } finally {
      state.busy = false;
      $("refresh").classList.remove("spin");
    }
    paintAll();
  }

  $("periods").addEventListener("click", (e) => {
    const p = e.target.closest("button")?.dataset.period;
    if (!p || p === state.period) return;
    state.period = p;
    paintAll();
    load();
  });

  $("tabs").addEventListener("click", (e) => {
    const tab = e.target.closest("button")?.dataset.tab;
    if (!tab || tab === state.tab) return;
    state.tab = tab;
    paintAll();
  });

  // 类目卡就是页签的快捷方式
  $("kinds").addEventListener("click", (e) => {
    const tab = e.target.closest("button")?.dataset.tab;
    if (!tab) return;
    state.tab = tab;
    paintAll();
    $("panel").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  // 账号页：点一行展开它的模型
  $("panel").addEventListener("click", (e) => {
    const tr = e.target.closest("tr.expandable");
    if (!tr || !tr.dataset.key) return;
    const key = tr.dataset.key;
    if (state.open.has(key)) state.open.delete(key);
    else state.open.add(key);
    paintTable();
  });

  $("refresh").addEventListener("click", () => load({ refresh: true }));

  // 页面看得见的时候每分钟刷一次
  setInterval(() => {
    if (!document.hidden) load();
  }, 60_000);

  applyTheme();
  words();
  load();
})();
