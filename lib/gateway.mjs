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
  return getJSON(url);
}

// 一页一页翻到 total，返回 { rows, total, complete }。
// complete 为 false 表示撞到 MAX_PAGES，明细不全（页面会提示）。
export async function usageRows(base, period, purpose) {
  const rows = [];
  let offset = 0;
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${base}/v1/magpie/usage/requests?period=${encodeURIComponent(period)}` +
      `&purpose=${encodeURIComponent(purpose)}&limit=${PAGE_LIMIT}&offset=${offset}`;
    const data = await getJSON(url);
    const got = Array.isArray(data?.rows) ? data.rows : [];
    total = Number(data?.total) || total;
    rows.push(...got);
    offset += got.length;
    if (!got.length || offset >= total) return { rows, total: Math.max(total, rows.length), complete: true };
  }
  return { rows, total: Math.max(total, rows.length), complete: false };
}
