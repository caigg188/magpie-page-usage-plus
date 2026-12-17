// magpie 网关的用量接口。与窗口里「用量」页读的是同一套 JSON
// （internal/usageapi），所以这里的数字与 magpie 自己显示的一致。
//
// 只用两个端点：
//   GET /v1/magpie/usage?period=…                      总量、时序、模型、供应商、供应商 key
//   GET /v1/magpie/usage/requests?period=…&purpose=…   逐条明细（limit 上限 500，需翻页）
const PAGE_LIMIT = 500;
const MAX_PAGES = 24; // 12000 行，够 30 天的搜索与 MCP

export class GatewayError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
  }
}

const DAY_MS = 86_400_000;

// 网关是**现算**汇总的：每次请求都要从 usage.jsonl 从头扫到窗口起点，
// 日志越大越慢，而日志没有上限。实测（324MB 账本）today 4.9s、7d 14.9s、
// 30d 16.7s、60 天区间 17s；写死 15s 会让 7 天和 30 天页签必超时。
// 这里按窗口跨度给上限，留足余量（账本继续长大时也不至于必挂）：
//   ≤1 天 20s、≤7 天 45s、≤31 天 120s、更长 180s。
const TIMEOUT_BY_SPAN = [
  { days: 1, ms: 20000 },
  { days: 7, ms: 45000 },
  { days: 31, ms: 120000 },
  { days: Infinity, ms: 180000 },
];

// period 有两种：`today` / `7d` / `30d`，或年度的 `YYYY-MM-DD..YYYY-MM-DD`
// （lib/annual-usage.mjs 的区间读取，单段最多 60 天）和环比的同类区间。
function spanDays(period) {
  const key = String(period || "");
  if (key === "today") return 1;
  if (key === "7d") return 7;
  if (key === "30d") return 30;
  const [from, to] = key.split("..");
  const start = Date.parse(from);
  const end = to ? Date.parse(to) : start;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 1;
  return Math.max(1, Math.round((end - start) / DAY_MS) + 1);
}

export function periodTimeout(period) {
  const days = spanDays(period);
  return TIMEOUT_BY_SPAN.find((tier) => days <= tier.days).ms;
}

async function getJSON(url, timeoutMs = 15000) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new GatewayError(`magpie 网关连不上：${err?.message || err}`);
  }
  if (!res.ok) throw new GatewayError(`magpie 网关返回 ${res.status}`, res.status);
  try {
    return await res.json();
  } catch (err) {
    throw new GatewayError(`magpie 网关的回复不是 JSON：${err?.message || err}`);
  }
}

export async function usageSummary(base, period) {
  const url = `${base}/v1/magpie/usage?period=${encodeURIComponent(period)}`;
  return getJSON(url, periodTimeout(period));
}

function requestsPage(base, period, purpose, limit, offset = 0) {
  const query = new URLSearchParams({ period, purpose, limit, offset });
  return getJSON(`${base}/v1/magpie/usage/requests?${query}`, periodTimeout(period));
}

// Pagination limits request rows, while the series covers the full period.
export function usageRequestSeries(base, period) {
  const query = new URLSearchParams({ period, limit: "1" });
  return getJSON(`${base}/v1/magpie/usage/requests?${query}`, periodTimeout(period));
}

export async function usageCount(base, period, purpose) {
  const data = await requestsPage(base, period, purpose, 1);
  return Number(data?.total) || (Array.isArray(data?.rows) ? data.rows.length : 0);
}

// 一页一页翻到 total，返回 { rows, total, complete }。
// complete 为 false 表示撞到 MAX_PAGES，明细不全（页面会提示）。
export async function usageRows(base, period, purpose) {
  const rows = [];
  let offset = 0;
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await requestsPage(base, period, purpose, PAGE_LIMIT, offset);
    const got = Array.isArray(data?.rows) ? data.rows : [];
    total = Number(data?.total) || total;
    rows.push(...got);
    offset += got.length;
    if (!got.length || offset >= total) return { rows, total: Math.max(total, rows.length), complete: true };
  }
  return { rows, total: Math.max(total, rows.length), complete: false };
}
